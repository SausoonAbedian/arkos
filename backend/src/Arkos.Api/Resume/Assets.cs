namespace Arkos.Api.Resume;

/// <summary>The resume's text, and the fonts and the crest its files are drawn with. They travel inside the program.</summary>
public static class Assets
{
    public static byte[] Read(string name)
    {
        using var stream = typeof(Assets).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"{name} is missing from the program.");
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return copy.ToArray();
    }
}
