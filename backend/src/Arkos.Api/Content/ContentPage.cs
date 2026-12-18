namespace Arkos.Api.Content;

/// <summary>A page with the copy being worked on and the copy visitors see.</summary>
public sealed class ContentPage
{
    public const string Resume = "resume";
    public const string About = "about";

    public static readonly IReadOnlySet<string> Keys = new HashSet<string> { Resume, About };

    public required string Key { get; init; }

    public ContentBody Draft { get; set; } = new();

    /// <summary>Goes up with every save, so two open windows can't silently overwrite each other.</summary>
    public int DraftVersion { get; set; }

    public ContentBody? Published { get; set; }

    public int PublishedVersion { get; set; }

    public DateTimeOffset? PublishedAt { get; set; }
}

/// <summary>How visitors can reach Arkos. There is only ever one row.</summary>
public sealed class ContactDetails
{
    public const int OnlyId = 1;

    public int Id { get; init; } = OnlyId;

    public string? Email { get; set; }

    public string? LinkedIn { get; set; }

    public string? GitHub { get; set; }
}
