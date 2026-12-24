#!/usr/bin/env bash
# Creates everything arkos.am runs on in Azure, or brings it in line with main.bicep and production.env.
#
#   az login                      once, as the owner of the Azure subscription
#   bash infra/deploy.sh <commit> the first time: the commit on main whose images to run
#   bash infra/deploy.sh          later: keeps the images that are running
#
# It is safe to run again: nothing is made twice, and the database keeps its password.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./production.env; set +a

az group create --name "$ARKOS_GROUP" --location "$ARKOS_LOCATION" --output none

running() { az containerapp show --resource-group "$ARKOS_GROUP" --name "$1" --query 'properties.template.containers[0].image' --output tsv 2>/dev/null || true; }
if [ $# -ge 1 ]; then
  ARKOS_WEB_IMAGE="ghcr.io/sausoonabedian/arkos-web:sha-$1"
  ARKOS_API_IMAGE="ghcr.io/sausoonabedian/arkos-api:sha-$1"
else
  ARKOS_WEB_IMAGE=$(running arkos-web)
  ARKOS_API_IMAGE=$(running arkos-api)
fi
[ -n "$ARKOS_WEB_IMAGE" ] && [ -n "$ARKOS_API_IMAGE" ] || { echo "Nothing is running yet. Say which commit of main to run: bash infra/deploy.sh <commit>"; exit 1; }

# The database's password is made here once, goes straight into Key Vault, and is never shown.
# A new one is made only when it is certain there is none: failing to read the one that exists stops the script, since
# a second password would lock the running site out of its database.
vault=$(az keyvault list --resource-group "$ARKOS_GROUP" --query '[0].name' --output tsv)
ARKOS_DATABASE_PASSWORD=""
if [ -n "$vault" ]; then
  saved=$(az keyvault secret list --vault-name "$vault" --query "length([?name=='database-password'])" --output tsv) \
    || { echo "Couldn't look into the Key Vault $vault. Nothing was changed. Check that you are signed in as its owner, then run this again."; exit 1; }
  if [ "$saved" != "0" ]; then
    ARKOS_DATABASE_PASSWORD=$(az keyvault secret show --vault-name "$vault" --name database-password --query value --output tsv) \
      || { echo "Couldn't read the database's password from the Key Vault $vault. Nothing was changed."; exit 1; }
    [ -n "$ARKOS_DATABASE_PASSWORD" ] || { echo "The database's password in the Key Vault $vault is empty. Nothing was changed."; exit 1; }
  fi
fi
if [ -z "$ARKOS_DATABASE_PASSWORD" ]; then
  # Letters and digits only, so it needs no escaping anywhere. The first three satisfy Azure's rule for a mix.
  ARKOS_DATABASE_PASSWORD="aB3$(openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | head -c 40)"
fi

ARKOS_DEPLOYER=$(az ad signed-in-user show --query id --output tsv)
export ARKOS_WEB_IMAGE ARKOS_API_IMAGE ARKOS_DATABASE_PASSWORD ARKOS_DEPLOYER

echo "Running $ARKOS_WEB_IMAGE and $ARKOS_API_IMAGE in $ARKOS_GROUP ($ARKOS_LOCATION)…"
az deployment group create --resource-group "$ARKOS_GROUP" --name arkos --parameters main.bicepparam \
  --query '{address: properties.outputs.address.value, wwwPointsTo: properties.outputs.webName.value, domainPointsTo: properties.outputs.staticIp.value, domainProof: properties.outputs.domainProof.value, vault: properties.outputs.vaultName.value, backups: properties.outputs.backupsName.value, database: properties.outputs.databaseName.value, releaseClientId: properties.outputs.releaseClientId.value}' \
  --output json
