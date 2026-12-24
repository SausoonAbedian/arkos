#!/usr/bin/env bash
# Copies the backups of arkos.am to this computer: every one that isn't here yet. Nothing in Azure changes.
# It uses your own sign-in to Azure, because neither the site nor anyone else may read them.
#
#   az login                                  once, as the owner of the Azure subscription
#   bash infra/download-backups.sh            into the folder arkos-backups in your home folder
#   bash infra/download-backups.sh <folder>   into another one
#
# It ends with an error when something went wrong, or when the site has made no backup for two days.
set -euo pipefail
folder=${1:-$HOME/arkos-backups}
. "$(dirname "$0")/production.env"

storage=$(az storage account list --resource-group "$ARKOS_GROUP" --query "[?starts_with(name, 'arkosbackup')].name | [0]" --output tsv | tr -d '\r')
[ -n "$storage" ] || { echo "There is no backup storage yet. infra/deploy.sh creates it."; exit 1; }
blob() { az storage blob "$@" --account-name "$storage" --auth-mode login --only-show-errors; }

names=$(blob list --container-name backups --num-results '*' --query 'sort([].name)' --output tsv | tr -d '\r')
mkdir -p "$folder"
new=0
for name in $names; do
  [[ $name =~ ^arkos-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.zip$ ]] || continue
  newest=$name
  [ -e "$folder/$name" ] && continue
  # It gets its name only once it is whole, so a download that broke off is made again the next time.
  blob download --container-name backups --name "$name" --file "$folder/$name.part" --output none
  unzip -tqq "$folder/$name.part"
  mv "$folder/$name.part" "$folder/$name"
  new=$((new + 1))
done

echo "$new new in $folder. The newest is ${newest:-none}."
[[ ${newest:-} > "arkos-$(date -u -d '-2 days' +%Y-%m-%d-%H%M%S).zip" ]] || { echo "The site has made no backup for two days. Admin's Logs say why."; exit 1; }
