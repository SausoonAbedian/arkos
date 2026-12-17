namespace Arkos.Api.Home;

/// <summary>What the top of the homepage shows. Its words are texts, see <see cref="Texts.ChangedText"/>. There is only ever one row. The buttons are hidden until Admin shows them.</summary>
public sealed class HomeSettings
{
    public const int OnlyId = 1;

    public int Id { get; init; } = OnlyId;

    public bool ShowText { get; set; } = true;

    public bool ShowPrimary { get; set; }

    public string PrimaryTarget { get; set; } = "projects";

    public bool ShowSecondary { get; set; }

    public string SecondaryTarget { get; set; } = "about";
}
