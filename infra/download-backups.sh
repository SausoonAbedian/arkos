#!/usr/bin/env bash
# Copies the backups of arkos.am to this computer: every one that isn't here yet. Nothing in Azure changes.
# It uses your own sign-in to Azure, because neither the site nor anyone else may read them.
#
#   az login                                  once, as the owner of the Azure subscription
#   bash infra/download-backups.sh            into the folder arkos-backups in your home folder
#   bash infra/download-backups.sh <folder>   into another one
#
# It ends with an error when something went wrong, a backup is damaged, or the site has made none for three hours.
set -euo pipefail
folder=${1:-$HOME/arkos-backups}
. "$(dirname "$0")/production.env"

storage=$(az storage account list --resource-group "$ARKOS_GROUP" --query "[?starts_with(name, 'arkosbackup')].name | [0]" --output tsv | tr -d '\r')
[ -n "$storage" ] || { echo "There is no backup storage yet. infra/deploy.sh creates it."; exit 1; }
blob() { az storage blob "$@" --account-name "$storage" --auth-mode login --only-show-errors; }

# In the order Azure received them. Its time counts, not the one in the name, which the site writes itself.
files=$(blob list --container-name backups --num-results '*' --query 'sort_by([], &properties.creationTime)[].[name, properties.creationTime]' --output tsv | tr -d '\r')
mkdir -p "$folder"
new=0
while IFS=$'\t' read -r name made; do
  [[ $name =~ ^arkos-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.zip$ ]] || continue
  if [ ! -e "$folder/$name" ]; then
    # shortcut: one download at a time, about a second each. For hundreds at once, azcopy is faster.
    # It gets its name only once it is whole, so a download that broke off is made again the next time.
    blob download --container-name backups --name "$name" --file "$folder/$name.part" --output none < /dev/null
    if ! unzip -tqq "$folder/$name.part" > /dev/null 2>&1; then
      # It can't be removed from Azure for 30 days, and must not keep the ones after it from coming.
      echo "Damaged, so it wasn't copied: $name"
      rm "$folder/$name.part"
      damaged=1
      continue
    fi
    mv "$folder/$name.part" "$folder/$name"
    new=$((new + 1))
  fi
  newest=$name at=$made
done <<< "$files"

echo "$new new in $folder. The newest good one is ${newest:-none}."
[[ ${at:-} > $(date -u -d '-3 hours' +%Y-%m-%dT%H:%M:%S) ]] || { echo "The site has made no good backup for three hours. Admin's Logs say why."; exit 1; }
[ -z "${damaged:-}" ]
