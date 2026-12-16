using Microsoft.AspNetCore.Identity;

namespace Arkos.Api.Data;

/// <summary>The site's only account. It is created from the command line; there is no sign-up.</summary>
public sealed class AdminUser : IdentityUser;
