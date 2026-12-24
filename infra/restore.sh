#!/usr/bin/env bash
# The backups of arkos.am: lists them, looks into one, and puts one back. It uses your own sign-in to Azure, because
# neither the site nor anyone else may read them.
#
#   az login                                 once, as the owner of the Azure subscription
#   bash infra/restore.sh                    lists the backups
#   bash infra/restore.sh <name>             reads one from start to end and says what is in it. Changes nothing
#   bash infra/restore.sh <name> --replace   puts it back
#
# What --replace does, in one step that happens whole or not at all, after a backup of the site as it is now:
#   replaced      projects, solved problems and their submissions
#   only added    visit counts and log entries: none is lost by going back in time
#   not touched   the Admin account, the LeetCode session, and what the site says, which is in its code
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./production.env; set +a

storage=$(az storage account list --resource-group "$ARKOS_GROUP" --query "[?starts_with(name, 'arkosbackup')].name | [0]" --output tsv)
[ -n "$storage" ] || { echo "There is no backup storage yet. infra/deploy.sh creates it."; exit 1; }

if [ $# -eq 0 ]; then
  exec az storage blob list --account-name "$storage" --container-name backups --auth-mode login \
    --query 'sort_by([].{Name: name, Bytes: properties.contentLength, Made: properties.creationTime}, &Name)' --output table
fi

name=$1
[[ $name =~ ^arkos-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.zip$ ]] || { echo "That isn't a backup's name. Without a name, this lists them."; exit 1; }
case ${2:-} in
  '') what=check ;;
  --replace) what=restore ;;
  *) echo "Unknown: $2. Only --replace can follow the name."; exit 1 ;;
esac

# The site can't read its own backups, so it gets a link that opens this one file, for an hour.
link=$(az storage blob generate-sas --account-name "$storage" --container-name backups --name "$name" --permissions r \
  --expiry "$(date -u -d '+1 hour' +%Y-%m-%dT%H:%MZ)" --https-only --auth-mode login --as-user --full-uri --output tsv)
az containerapp exec --resource-group "$ARKOS_GROUP" --name arkos-api --command "dotnet Arkos.Api.dll backup $what $link"
