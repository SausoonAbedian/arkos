namespace Arkos.Api.Languages;

/// <summary>A language visitors are offered besides English. Switched on in Admin once its texts are ready.</summary>
public sealed class OfferedLanguage
{
    public required string Code { get; init; }
}

/// <summary>A fixed text of the site that was changed in Admin. What isn't here shows as it is in the website's code.</summary>
public sealed class ChangedText
{
    public required string Language { get; init; }

    public required string Key { get; init; }

    public required string Text { get; set; }

    /// <summary>
    /// For a translation, the changed English it was written for, or null if the English was still the original.
    /// Once the English is something else, the translation is outdated and no longer shows.
    /// </summary>
    public string? English { get; set; }
}

/// <summary>How often a language the site doesn't have was wanted. Totals only, like the visits.</summary>
public sealed class LanguageRequest
{
    /// <summary>In UTC.</summary>
    public required DateOnly Day { get; init; }

    public required string Language { get; init; }

    public required string Country { get; init; }

    /// <summary>Picked from the list by a visitor, rather than guessed from their country.</summary>
    public required bool Chosen { get; init; }

    public required int Count { get; init; }
}
