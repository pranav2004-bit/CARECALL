// CareCall on Azure: App Service (Linux, Node 22) + Azure Database for PostgreSQL Flexible Server.
//
//   az group create -n carecall-rg -l centralindia
//   az deployment group create -g carecall-rg -f infra/main.bicep \
//     -p appName=carecall-yourname postgresAdminPassword='<strong password>' jwtSecret='<64 hex chars>'
//
// Optional integrations are empty by default and can be filled in later in the App Service
// configuration (Settings → Environment variables) without redeploying this template.

@description('Globally unique name; the site becomes https://<appName>.azurewebsites.net')
@minLength(3)
@maxLength(40)
param appName string

param location string = resourceGroup().location

@description('App Service plan size. B1 suits a pilot; use P1v3 or above for production load.')
param appServiceSku string = 'B1'

param postgresAdminLogin string = 'carecalladmin'

@secure()
@minLength(12)
param postgresAdminPassword string

@secure()
@minLength(32)
param jwtSecret string

@secure()
param azureOpenAIApiKey string = ''
param azureOpenAIEndpoint string = ''
param azureOpenAIDeployment string = ''

param twilioAccountSid string = ''
@secure()
param twilioAuthToken string = ''
param twilioSmsFrom string = ''
param twilioWhatsappFrom string = ''

param razorpayKeyId string = ''
@secure()
param razorpayKeySecret string = ''
@secure()
param razorpayWebhookSecret string = ''

var siteHost = '${appName}.azurewebsites.net'
var dbName = 'carecall'

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2022-12-01' = {
  name: '${appName}-pg'
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: 32
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
  }
}

resource postgresDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2022-12-01' = {
  parent: postgres
  name: dbName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

// Lets Azure services (including this App Service) reach the database. For stricter
// isolation, replace with VNet integration and a private endpoint.
resource postgresAllowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2022-12-01' = {
  parent: postgres
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource plan 'Microsoft.Web/serverfarms@2023-01-01' = {
  name: '${appName}-plan'
  location: location
  kind: 'linux'
  sku: {
    name: appServiceSku
  }
  properties: {
    reserved: true
  }
}

resource site 'Microsoft.Web/sites@2023-01-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appCommandLine: 'node server/src/index.js'
      webSocketsEnabled: true
      alwaysOn: true
      http20Enabled: true
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      healthCheckPath: '/api/health'
      appSettings: [
        { name: 'NODE_ENV', value: 'production' }
        { name: 'PORT', value: '8080' }
        { name: 'WEBSITES_PORT', value: '8080' }
        { name: 'JWT_SECRET', value: jwtSecret }
        { name: 'DATABASE_URL', value: 'postgres://${postgresAdminLogin}:${uriComponent(postgresAdminPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${dbName}?sslmode=require' }
        { name: 'CORS_ORIGINS', value: 'https://${siteHost}' }
        { name: 'UPLOAD_DIR', value: '/home/carecall/uploads' }
        { name: 'APP_TIMEZONE', value: 'Asia/Kolkata' }
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'false' }
        { name: 'AZURE_OPENAI_ENDPOINT', value: azureOpenAIEndpoint }
        { name: 'AZURE_OPENAI_API_KEY', value: azureOpenAIApiKey }
        { name: 'AZURE_OPENAI_DEPLOYMENT', value: azureOpenAIDeployment }
        { name: 'TWILIO_ACCOUNT_SID', value: twilioAccountSid }
        { name: 'TWILIO_AUTH_TOKEN', value: twilioAuthToken }
        { name: 'TWILIO_SMS_FROM', value: twilioSmsFrom }
        { name: 'TWILIO_WHATSAPP_FROM', value: twilioWhatsappFrom }
        { name: 'RAZORPAY_KEY_ID', value: razorpayKeyId }
        { name: 'RAZORPAY_KEY_SECRET', value: razorpayKeySecret }
        { name: 'RAZORPAY_WEBHOOK_SECRET', value: razorpayWebhookSecret }
      ]
    }
  }
  dependsOn: [
    postgresDb
    postgresAllowAzure
  ]
}

output siteUrl string = 'https://${siteHost}'
output postgresHost string = postgres.properties.fullyQualifiedDomainName
output razorpayWebhookUrl string = 'https://${siteHost}/api/payments/webhook'
