// Everything arkos.am runs on in Azure, in one resource group. Created and updated by deploy.sh.
//
// The website is the only part the internet can reach. The API answers only the website, the database only Azure's own
// network with a password that lives in Key Vault, and the storage only the API. The backups have a storage of their own.

@description('Where everything is created, except the backups.')
param location string = resourceGroup().location

@description('Where the backups lie: another region, so that one accident can\'t take the site and its backups.')
param backupLocation string

@description('The website\'s image, with its tag.')
param webImage string

@description('The API\'s image, with its tag.')
param apiImage string

@description('The database\'s password. deploy.sh makes it once and keeps it in Key Vault.')
@secure()
param databasePassword string

@description('Who runs this deployment. They may read and change what is in Key Vault.')
param deployerId string

@description('The GitHub repository whose releases may update the two apps, as owner/name.')
param repository string

@description('How many proxies in front of the API add a visitor\'s address. See ForwardedHeaders in the API.')
param forwardedHeadersLimit int = 2

@description('Keeps one copy of the website running, so the first visitor after a quiet hour doesn\'t wait.')
param keepWebAwake bool = true

@description('For how many seconds browsers are told to use only https for the site (HSTS). They remember it for that long, so it can\'t be taken back sooner. 0 sends nothing.')
@minValue(0)
param hstsSeconds int = 0

@description('True once the secrets maxmind-account and maxmind-key are in Key Vault. Without them, visitors\' countries are unknown.')
param countries bool = false

@description('The site\'s own addresses, such as arkos.am and www.arkos.am.')
param domains string[] = []

@description('"added" once the DNS records exist: Azure then knows the addresses. "bound" after that: Azure makes their certificates and serves them.')
@allowed(['added', 'bound'])
param domainStep string = 'added'

var unique = uniqueString(resourceGroup().id)
var roles = {
  contributor: 'b24988ac-6180-42a0-ab88-20f7382dd24c'
  identityOperator: 'f1a07417-d97a-45cb-824c-7a7467783830'
  monitoringReader: '43d0d8ad-25c7-4714-9337-8ba259a9fe05'
  vaultAdministrator: '00482a5a-887f-4fb3-b363-3b7fe8e74483'
  vaultCrypto: '12338af0-0e69-4776-bea7-57ae8d297424'
  vaultReader: '4633458b-17de-408a-b874-0445c86b69e6'
}

// ---- Nothing here is deleted by accident

// Deleting the database server would also delete Azure's own backups of it. While this lock is on, nothing in the
// group can be deleted, and no role can be taken away; to do either on purpose, remove the lock first.
resource keep 'Microsoft.Authorization/locks@2020-05-01' = {
  name: 'keep-arkos'
  properties: {
    level: 'CanNotDelete'
    notes: 'Nothing in this group can be deleted while this lock is on. Deleting the database server would also delete its backups.'
  }
}

// ---- Who the site is, and who may release it

resource site 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'arkos-site'
  location: location
}

// GitHub proves who it is with a short-lived token for the "production" environment, so no password is kept there.
resource release 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'arkos-release'
  location: location

  resource github 'federatedIdentityCredentials' = {
    name: 'github-production'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${repository}:environment:production'
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

// ---- Logs

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'arkos-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

// ---- Secrets and the key that locks the sign-in keys

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'arkos-${unique}'
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
  }

  resource siteKeys 'keys' = {
    name: 'site-keys'
    properties: {
      kty: 'RSA'
      keySize: 3072
      keyOps: ['wrapKey', 'unwrapKey']
    }
  }

  resource password 'secrets' = {
    name: 'database-password'
    properties: { value: databasePassword }
  }

  resource database 'secrets' = {
    name: 'database-connection'
    properties: {
      value: 'Host=${postgres.properties.fullyQualifiedDomainName};Database=arkos;Username=arkos;Password=${databasePassword};SSL Mode=VerifyFull'
    }
  }

  resource blobs 'secrets' = {
    name: 'blobs-connection'
    properties: {
      value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
    }
  }
}

resource deployerManagesVault 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, deployerId, roles.vaultAdministrator)
  properties: {
    principalId: deployerId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.vaultAdministrator)
  }
}

resource siteReadsSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, site.id, roles.vaultReader)
  properties: {
    principalId: site.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.vaultReader)
  }
}

resource siteUsesKeys 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, site.id, roles.vaultCrypto)
  properties: {
    principalId: site.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.vaultCrypto)
  }
}

// ---- The API's own files: the country file, and log entries that wait for the database

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'arkos${unique}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

// A file that was removed or overwritten, by a mistake or by someone who got in, can be brought back for 14 days.
resource storedFiles 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 14 }
  }
}

// ---- Backups

module backups 'backups.bicep' = {
  name: 'backups'
  params: {
    location: backupLocation
    name: 'arkosbackup${unique}'
    siteId: site.properties.principalId
    ownerId: deployerId
  }
}

// ---- Database

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: 'arkos-${unique}'
  location: location
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '17'
    administratorLogin: 'arkos'
    administratorLoginPassword: databasePassword
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
  }

  resource arkos 'databases' = {
    name: 'arkos'
  }

  // The apps have no fixed address of their own, so the database listens to Azure's network, and to nothing else.
  // What keeps strangers inside Azure out is the password, which only Key Vault and the API know.
  resource azure 'firewallRules' = {
    name: 'azure-services'
    properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
  }

  // Makes an address that keeps sending wrong passwords wait longer each time.
  resource throttle 'configurations' = {
    name: 'connection_throttle.enable'
    properties: { value: 'on', source: 'user-override' }
    // The server takes one change at a time.
    dependsOn: [arkos, azure]
  }
}

// ---- The two apps

resource apps 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'arkos'
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

// What each of the two apps may use. Admin's Performance page shows the processor and the memory in % of it.
var appSize = { cores: '0.25', gigabytes: '0.5' }

var vaultSecrets = concat(
  [
    { name: 'database', keyVaultUrl: vault::database.properties.secretUri, identity: site.id }
    { name: 'blobs', keyVaultUrl: vault::blobs.properties.secretUri, identity: site.id }
  ],
  countries
    ? [
        { name: 'maxmind-account', keyVaultUrl: '${vault.properties.vaultUri}secrets/maxmind-account', identity: site.id }
        { name: 'maxmind-key', keyVaultUrl: '${vault.properties.vaultUri}secrets/maxmind-key', identity: site.id }
      ]
    : []
)

var apiSettings = concat(
  [
    { name: 'ConnectionStrings__Arkos', secretRef: 'database' }
    { name: 'ConnectionStrings__Blobs', secretRef: 'blobs' }
    { name: 'Backups__Address', value: backups.outputs.address }
    { name: 'DataProtection__KeyVaultKey', value: vault::siteKeys.properties.keyUri }
    // Which identity the API uses to open Key Vault.
    { name: 'AZURE_CLIENT_ID', value: site.properties.clientId }
    { name: 'ForwardedHeaders__Limit', value: string(forwardedHeadersLimit) }
    // Where Azure measures the site, for Admin's Performance page. The two apps are named here, not referenced, because
    // these settings are part of one of them.
    { name: 'Performance__Website', value: resourceId('Microsoft.App/containerApps', 'arkos-web') }
    { name: 'Performance__Api', value: resourceId('Microsoft.App/containerApps', 'arkos-api') }
    { name: 'Performance__Database', value: postgres.id }
    { name: 'Performance__Cores', value: appSize.cores }
    { name: 'Performance__MemoryGigabytes', value: appSize.gigabytes }
  ],
  countries
    ? [
        { name: 'Countries__MaxMindAccount', secretRef: 'maxmind-account' }
        { name: 'Countries__MaxMindKey', secretRef: 'maxmind-key' }
      ]
    : []
)

// Always exactly one copy: it also fetches the projects and solved problems on a schedule and counts visits in its own
// memory, so none would stop that work and two would do it twice.
resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'arkos-api'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${site.id}': {} }
  }
  properties: {
    environmentId: apps.id
    configuration: {
      activeRevisionsMode: 'Single'
      // Only the website can call it, by the name http://arkos-api.
      ingress: {
        external: false
        targetPort: 8080
        transport: 'http'
        allowInsecure: true
      }
      secrets: vaultSecrets
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: { cpu: json(appSize.cores), memory: '${appSize.gigabytes}Gi' }
          env: apiSettings
          probes: [
            // It brings the database up to date as it starts, which can take a while the first time.
            { type: 'Startup', httpGet: { path: '/health/ready', port: 8080 }, initialDelaySeconds: 3, periodSeconds: 10, failureThreshold: 10 }
            { type: 'Liveness', httpGet: { path: '/health/live', port: 8080 }, periodSeconds: 30 }
            { type: 'Readiness', httpGet: { path: '/health/ready', port: 8080 }, periodSeconds: 15 }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [siteReadsSecrets, siteUsesKeys, postgres::arkos, postgres::azure]
}

var bound = domainStep == 'bound'

// Azure checks the DNS records, then makes each certificate and renews it by itself.
resource certificates 'Microsoft.App/managedEnvironments/managedCertificates@2024-03-01' = [
  for domain in (bound ? domains : []): {
    parent: apps
    name: 'cert-${replace(domain, '.', '-')}'
    location: location
    properties: {
      subjectName: domain
      // A name of its own, like www.arkos.am, is proven by its CNAME record. The bare arkos.am is proven by answering.
      domainControlValidation: length(split(domain, '.')) > 2 ? 'CNAME' : 'HTTP'
    }
  }
]

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'arkos-web'
  location: location
  properties: {
    environmentId: apps.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
        customDomains: [
          for (domain, i) in domains: bound
            ? { name: domain, bindingType: 'SniEnabled', certificateId: certificates[i].id }
            : { name: domain, bindingType: 'Disabled' }
        ]
      }
    }
    template: {
      containers: [
        {
          name: 'web'
          image: webImage
          resources: { cpu: json(appSize.cores), memory: '${appSize.gigabytes}Gi' }
          env: [
            { name: 'BACKEND_URL', value: 'http://${api.name}' }
            { name: 'HSTS_SECONDS', value: string(hstsSeconds) }
          ]
          probes: [
            { type: 'Startup', tcpSocket: { port: 3000 }, periodSeconds: 5, failureThreshold: 10 }
          ]
        }
      ]
      scale: { minReplicas: keepWebAwake ? 1 : 0, maxReplicas: 1 }
    }
  }
}

// ---- The API reads how the site is doing, for Admin's Performance page: the numbers of these three, and nothing else

resource siteMeasuresApi 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: api
  name: guid(api.id, site.id, roles.monitoringReader)
  properties: {
    principalId: site.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.monitoringReader)
  }
}

resource siteMeasuresWeb 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: web
  name: guid(web.id, site.id, roles.monitoringReader)
  properties: {
    principalId: site.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.monitoringReader)
  }
}

resource siteMeasuresDatabase 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: postgres
  name: guid(postgres.id, site.id, roles.monitoringReader)
  properties: {
    principalId: site.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.monitoringReader)
  }
}

// ---- What a release may do: put a new image on the two apps, and nothing else

resource releaseUpdatesApi 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: api
  name: guid(api.id, release.id, roles.contributor)
  properties: {
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.contributor)
  }
}

resource releaseUpdatesWeb 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: web
  name: guid(web.id, release.id, roles.contributor)
  properties: {
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.contributor)
  }
}

// Updating the API means handing it its identity again, which Azure asks permission for.
resource releaseKeepsIdentity 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: site
  name: guid(site.id, release.id, roles.identityOperator)
  properties: {
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.identityOperator)
  }
}

// ---- What the next steps need

@description('The site\'s temporary address, before arkos.am points here.')
output address string = 'https://${web.properties.configuration.ingress.fqdn}'

@description('For the DNS records: what a name of its own (www) points to.')
output webName string = web.properties.configuration.ingress.fqdn

@description('For the DNS records: what the bare domain points to.')
output staticIp string = apps.properties.staticIp

@description('For the DNS records: the text that proves the domain is yours.')
output domainProof string = web.properties.customDomainVerificationId

output vaultName string = vault.name

@description('The storage with the backups.')
output backupsName string = split(split(backups.outputs.address, '//')[1], '.')[0]
output databaseName string = postgres.name

@description('For GitHub: who a release signs in as.')
output releaseClientId string = release.properties.clientId
