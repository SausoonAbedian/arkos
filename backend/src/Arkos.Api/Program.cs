using Arkos.Api.Admin;
using Arkos.Api.Data;
using Arkos.Api.Security;
using Arkos.Api.Status;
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
app.MapAdmin();

await app.RunAsync();
return 0;
