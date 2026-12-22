using System.Text.Json;
using System.Text.Json.Serialization;
using Arkos.Api.Admin;
using Arkos.Api.Backups;
using Arkos.Api.Content;
using Arkos.Api.Data;
using Arkos.Api.Logs;
using Arkos.Api.Performance;
using Arkos.Api.Photos;
using Arkos.Api.Resume;
using Arkos.Api.Security;
using Arkos.Api.Status;
using Arkos.Api.Texts;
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
builder.Services.AddMemoryCache();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<ContentService>();
builder.Services.AddScoped<PhotoService>();
builder.Services.AddSingleton<PhotoStorage>();

var app = builder.Build();

if (args is ["admin", .. var command])
{
    return await AdminCommands.RunAsync(app.Services, command);
}

app.UseForwardedHeaders();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

// Live: the process answers. Ready: its database answers too. Neither is reachable through the website.
app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready");
app.MapStatus();
app.MapPublicContent();
app.MapPhotos();
app.MapResume();
app.MapTrackedPages();
app.MapVisits();
app.MapTexts();

var admin = app.MapAdmin(AutomaticSignIn.IsOn(app.Configuration));
admin.MapAdminContent();
admin.MapAdminPhotos();
admin.MapAdminResume();
admin.MapAdminTrackers();
admin.MapAdminVisits();
admin.MapAdminTexts();
admin.MapAdminLogs();
admin.MapAdminBackups();
admin.MapAdminPerformance();

await app.RunAsync();
return 0;
