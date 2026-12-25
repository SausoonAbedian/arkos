// Where the site's backups lie: a storage of their own, in another region than the site, so that one accident can't take
// both. main.bicep creates it together with the site. It stands alone here so that it can also be tried by itself.
//
// Who may do what:
// - the site adds new files, and nothing else: no reading, listing, changing or deleting
// - the owner reads them, in the Azure portal or with infra/restore.sh
// - for the days below nobody deletes or changes one
// There is no key for the whole storage, so nothing that could be stolen opens it.

@description('Another region than the site\'s.')
param location string

@description('The name of the storage, unique in all of Azure.')
param name string

@description('The identity the site has in Azure.')
param siteId string

@description('Who opens the backups: the site\'s owner.')
param ownerId string

@description('For how many days a backup can\'t be deleted or changed. The owner can still shorten or end this. Locking it for good is a step of its own, in Azure, and can\'t be undone.')
@minValue(1)
param keptDays int = 30

var readFiles = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1')

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: name
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    allowCrossTenantReplication: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }

  resource files 'blobServices' = {
    name: 'default'

    // Azure can't clean up a container whose files are kept from being deleted. All of them stay: at 25 KB
    // an hour, a year of them is about 0.2 GB.
    resource backups 'containers' = {
      name: 'backups'
      properties: { publicAccess: 'None' }

      resource keep 'immutabilityPolicies' = {
        name: 'default'
        properties: { immutabilityPeriodSinceCreationInDays: keptDays }
      }
    }
  }
}

// Azure's own roles that can add a file can also change and delete one.
resource addFiles 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'arkos-add-files')
  properties: {
    roleName: 'Arkos: add files (${resourceGroup().name})'
    description: 'Adds new files to a storage. Can\'t read, list, change or delete any.'
    type: 'CustomRole'
    assignableScopes: [resourceGroup().id]
    permissions: [
      { dataActions: ['Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action'] }
    ]
  }
}

resource siteAddsFiles 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage::files::backups
  name: guid(storage.id, siteId, addFiles.id)
  properties: {
    principalId: siteId
    // In a brand-new setup the site's identity is seconds old, and Azure may not find it unless it is told the kind.
    // Whoever tries this module alone is both the site and the owner.
    principalType: siteId == ownerId ? 'User' : 'ServicePrincipal'
    roleDefinitionId: addFiles.id
  }
}

resource ownerReadsFiles 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (ownerId != siteId) {
  scope: storage
  name: guid(storage.id, ownerId, readFiles)
  properties: {
    principalId: ownerId
    roleDefinitionId: readFiles
  }
}

@description('Where the site sends its backups.')
output address string = '${storage.properties.primaryEndpoints.blob}${storage::files::backups.name}'
