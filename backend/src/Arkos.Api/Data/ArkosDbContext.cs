using Microsoft.EntityFrameworkCore;

namespace Arkos.Api.Data;

public sealed class ArkosDbContext(DbContextOptions<ArkosDbContext> options) : DbContext(options);
