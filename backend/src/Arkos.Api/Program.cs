using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Admin;
using Arkos.Api.Backups;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Performance;
using Arkos.Api.Resume;
using Arkos.Api.Security;
using Arkos.Api.Status;
using Arkos.Api.Trackers;
using Arkos.Api.Visits;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

builder.Services.AddDbContext<ArkosDbContext>((services, options) =>
{
    var connectionString = services.GetRequiredService<IConfiguration>().GetConnectionString("Arkos")
        ?? throw new InvalidOperationException("The connection string 'Arkos' is not set.");
    options.UseNpgsql(connectionString);
});
builder.Services.AddSingleton<DatabaseMigrator>();
builder.Services.AddHostedService(services => services.GetRequiredService<DatabaseMigrator>());
builder.Services.AddHealthChecks()
    .AddDbContextCheck<ArkosDbContext>("database")
    .AddCheck<DatabaseMigrator>("migrations");
builder.Services.AddArkosSecurity(builder.Configuration);
builder.Services.AddTrackers(builder.Configuration);
builder.Services.AddVisits();
builder.Services.AddEventLog();
builder.Services.AddBackups();
builder.Services.AddPerformance();
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));
builder.Services.AddSingleton(TimeProvider.System);

var app = builder.Build();

if (args is ["admin", .. var command])
{
    return await AdminCommands.RunAsync(app.Services, command);
}

if (args is ["backup", .. var order])
{
    return await BackupCommands.RunAsync(app.Services, order);
}

app.UseForwardedHeaders();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

// Live: the process answers. Ready: its database answers too. Neither is reachable through the website.
app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready");
app.MapStatus();
app.MapResume();
app.MapTrackedPages();
app.MapVisits();

// Admin is for looking. The only thing that can be entered there is the LeetCode session.
var admin = app.MapAdmin(AutomaticSignIn.IsOn(app.Configuration));
admin.MapAdminVisits();
admin.MapAdminPerformance();
admin.MapAdminLogs();
admin.MapAdminLastBackup();
admin.MapAdminLeetCode();

await app.RunAsync();
return 0;
