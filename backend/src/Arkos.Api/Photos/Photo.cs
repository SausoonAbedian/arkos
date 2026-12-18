namespace Arkos.Api.Photos;

/// <summary>A stored photo. The picture itself is in blob storage, in two sizes, under this id.</summary>
public sealed class Photo
{
    public required Guid Id { get; init; }

    public required int Width { get; init; }

    public required int Height { get; init; }

    public required DateTimeOffset AddedAt { get; init; }
}

public sealed record PhotoSize(int Width, int Height);
