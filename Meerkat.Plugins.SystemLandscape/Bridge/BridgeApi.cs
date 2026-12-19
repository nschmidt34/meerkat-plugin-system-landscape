using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace Meerkat.Plugins.SystemLandscape.Bridge;

/// <summary>How an exchange with the service went.</summary>
/// <param name="Status">The HTTP status; 0 where there was no answer at all.</param>
/// <param name="Reply">What it said, where the status is 200 and it could be read.</param>
internal sealed record BridgeAnswer(int Status, BridgeReply? Reply);

internal interface IBridgeApi
{
    /// <summary>One exchange. The service holds it for up to a second while it has nothing to ask for.</summary>
    Task<BridgeAnswer> PollAsync(Uri baseAddress, string key, BridgePoll poll, CancellationToken cancellationToken);
}

internal sealed class HttpBridgeApi : IBridgeApi
{
    internal static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true };

    // The key is only for the service of this computer: no proxy, and nobody is followed elsewhere.
    private readonly HttpClient _client = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseProxy = false,
        UseCookies = false,
        ConnectTimeout = TimeSpan.FromSeconds(2),
    })
    {
        Timeout = TimeSpan.FromSeconds(10),
        MaxResponseContentBufferSize = 1024 * 1024,
    };

    public async Task<BridgeAnswer> PollAsync(Uri baseAddress, string key, BridgePoll poll, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(baseAddress, "api/bridge/poll"));
        request.Headers.TryAddWithoutValidation("X-LK-Bridge", key);
        request.Content = new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(poll, Json));
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        try
        {
            using var response = await _client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                return new BridgeAnswer((int)response.StatusCode, null);
            }

            var body = await response.Content.ReadAsByteArrayAsync(cancellationToken).ConfigureAwait(false);
            return new BridgeAnswer(200, JsonSerializer.Deserialize<BridgeReply>(body, Json));
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException
            || (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested))
        {
            return new BridgeAnswer(0, null);
        }
    }
}

/// <summary>The key the service leaves in a file that only the user can read; who has it may fetch what the page asks for.</summary>
internal static class BridgeKey
{
    public static string File => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile, Environment.SpecialFolderOption.DoNotVerify),
        ".config", "laborkarte", "bridge.key");

    public static string? Read() => Read(File);

    internal static string? Read(string path)
    {
        try
        {
            var text = new FileInfo(path) is { Exists: true, Length: <= 1024 } ? System.IO.File.ReadAllText(path).Trim() : string.Empty;

            // It goes into a header.
            return text.Length > 0 && text.All(character => character is > ' ' and < '\u007f') ? text : null;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }
}
