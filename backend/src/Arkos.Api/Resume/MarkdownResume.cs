using System.Text;
using System.Text.RegularExpressions;

namespace Arkos.Api.Resume;

public static partial class MarkdownResume
{
    public static byte[] Write(ResumeDocument resume)
    {
        ArgumentNullException.ThrowIfNull(resume);
        var text = new StringBuilder();
        Line(text, $"# {Plain(resume.Name)}");
        if (resume.Headline is { } headline)
        {
            Line(text, $"**{Plain(headline)}**");
        }

        if (resume.Contact.Count > 0)
        {
            Line(text, string.Join(" · ", resume.Contact.Select(link => $"[{Plain(link.Text)}]({link.Address})")));
        }

        Parts(text, resume.Summary);
        foreach (var section in resume.Sections)
        {
            Node(text, section, level: 2);
        }

        return Encoding.UTF8.GetBytes(text.ToString().TrimEnd() + "\n");
    }

    private static void Node(StringBuilder text, ResumeNode node, int level)
    {
        if (ResumeNode.Join(", ", node.Title, node.Subtitle) is { } title)
        {
            Line(text, $"{new string('#', Math.Min(level, 6))} {Plain(title)}");
        }

        if (node.Details is { } details)
        {
            Line(text, $"*{Plain(details)}*");
        }

        Parts(text, node.Text);
        if (node.Link is { } link)
        {
            Line(text, $"<{link}>");
        }

        if (node.Tags.Count > 0)
        {
            // With a name, so it's clear what they are, also when this file is uploaded again.
            Line(text, $"Skills: {Plain(string.Join(", ", node.Tags))}");
        }

        foreach (var child in node.Children)
        {
            Node(text, child, level + 1);
        }
    }

    private static void Parts(StringBuilder text, IReadOnlyList<TextPart> parts)
    {
        for (var i = 0; i < parts.Count; i++)
        {
            text.Append(parts[i].IsBullet ? "- " : "").Append(Plain(parts[i].Text)).Append('\n');
            if (!parts[i].IsBullet || i == parts.Count - 1 || !parts[i + 1].IsBullet)
            {
                text.Append('\n');
            }
        }
    }

    private static void Line(StringBuilder text, string line) => text.Append(line).Append("\n\n");

    /// <summary>Keeps characters such as * and # from being read as formatting.</summary>
    private static string Plain(string value) => LineStart().Replace(Special().Replace(value, @"\$0"), @"\$0");

    [GeneratedRegex(@"[\\`*_\[\]<>]")]
    private static partial Regex Special();

    [GeneratedRegex(@"^[#+-]|(?<=^\d+)[.)]")]
    private static partial Regex LineStart();
}
