namespace Arkos.Api.Texts;

/// <summary>A text of the homepage that was changed in Admin. What isn't here shows as it is in the website's code.</summary>
public sealed class ChangedText
{
    public required string Key { get; init; }

    public required string Text { get; set; }
}
