using Arkos.Api.Data;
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
builder.Services.AddHealthChecks().AddDbContextCheck<ArkosDbContext>("database");

var app = builder.Build();

// Live: the process answers. Ready: its database answers too. Neither is reachable through the website.
app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready");
app.MapStatus();

app.Run();
