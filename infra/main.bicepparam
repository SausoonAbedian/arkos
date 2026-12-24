// deploy.sh fills these in from production.env and from what is already running.
using 'main.bicep'

param webImage = readEnvironmentVariable('ARKOS_WEB_IMAGE')
param apiImage = readEnvironmentVariable('ARKOS_API_IMAGE')
param databasePassword = readEnvironmentVariable('ARKOS_DATABASE_PASSWORD')
param deployerId = readEnvironmentVariable('ARKOS_DEPLOYER')
param backupLocation = readEnvironmentVariable('ARKOS_BACKUP_LOCATION')
param repository = readEnvironmentVariable('ARKOS_REPOSITORY')
param forwardedHeadersLimit = int(readEnvironmentVariable('ARKOS_FORWARDED_LIMIT', '2'))
param keepWebAwake = bool(readEnvironmentVariable('ARKOS_KEEP_WEB_AWAKE', 'true'))
param hstsSeconds = int(readEnvironmentVariable('ARKOS_HSTS_SECONDS', '0'))
param countries = bool(readEnvironmentVariable('ARKOS_COUNTRIES', 'false'))
param domains = filter(split(readEnvironmentVariable('ARKOS_DOMAINS', ''), ','), domain => !empty(domain))
param domainStep = readEnvironmentVariable('ARKOS_DOMAIN_STEP', 'added')
