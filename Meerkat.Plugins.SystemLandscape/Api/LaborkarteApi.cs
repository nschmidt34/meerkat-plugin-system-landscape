using System.Net;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Api;

/// <summary>Why a request to the Laborkarte did not give an answer.</summary>
public enum ApiFailure
{
    None,
    Unreachable,
    TimedOut,
    Unauthorized,
    NotFound,
    ServerError,
    BadAnswer,
}

/// <summary>An answer or the reason for none. The text never contains the access key.</summary>
public sealed record ApiResult<T>(T? Value, ApiFailure Failure, string Message)
    where T : class
{
    public bool IsOk => Failure == ApiFailure.None && Value is not null;

    public static ApiResult<T> Ok(T value) => new(value, ApiFailure.None, string.Empty);

    public static ApiResult<T> Failed(ApiFailure failure, string message) => new(null, failure, message);
}

/// <summary>What the widget asks of the service. All calls only read.</summary>
public interface ILaborkarteApi
{
    Task<ApiResult<LabSummary>> GetSummaryAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken);

    Task<ApiResult<LabTopology>> GetTopologyAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken);

    /// <summary>What the page shows beyond the summary: the parts of the machines and the progress of the printer.</summary>
    Task<ApiResult<LabState>> GetStateAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken);

    Task<ApiResult<IReadOnlyList<LabActivity>>> GetActivityAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken);
}

/// <summary>
/// Reads from the Laborkarte over HTTP with GET and nothing else. The access key travels in a cookie, as the
/// service expects it, never in the address, and is not part of any message.
/// </summary>
public sealed class HttpLaborkarteApi : ILaborkarteApi, IDisposable
{
    /// <summary>More than the service ever sends; anything bigger is not read.</summary>
    internal const int MaxAnswerBytes = 4 * 1024 * 1024;

    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(5);

    private readonly HttpClient _client;

    public HttpLaborkarteApi()
        : this(new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false,
            ConnectTimeout = TimeSpan.FromSeconds(3),
        })
    {
    }

    internal HttpLaborkarteApi(HttpMessageHandler handler)
    {
        _client = new HttpClient(handler, disposeHandler: true) { Timeout = System.Threading.Timeout.InfiniteTimeSpan };
    }

    /// <summary>Whether the key can be sent in a cookie as it is: printable characters without separators and quotes.</summary>
    public static bool IsValidKey(string? key) =>
        !string.IsNullOrEmpty(key) && key.Length <= 256 && key.All(c => c is > ' ' and < '\u007f' and not ';' and not ',' and not '"' and not '\\');

    public Task<ApiResult<LabSummary>> GetSummaryAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken) =>
        GetAsync(baseAddress, "api/summary", accessKey, LabJson.ParseSummary, cancellationToken);

    public Task<ApiResult<LabTopology>> GetTopologyAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken) =>
        GetAsync(baseAddress, "api/topology", accessKey, LabJson.ParseTopology, cancellationToken);

    public Task<ApiResult<LabState>> GetStateAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken) =>
        GetAsync(baseAddress, "api/state", accessKey, LabJson.ParseState, cancellationToken);

    public Task<ApiResult<IReadOnlyList<LabActivity>>> GetActivityAsync(Uri baseAddress, string? accessKey, CancellationToken cancellationToken) =>
        GetAsync(baseAddress, "api/ticker", accessKey, LabJson.ParseTicker, cancellationToken);

    public void Dispose() => _client.Dispose();

    private async Task<ApiResult<T>> GetAsync<T>(Uri baseAddress, string path, string? accessKey, Func<string, T> parse, CancellationToken cancellationToken)
        where T : class
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(RequestTimeout);
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(baseAddress, path));
            if (!string.IsNullOrEmpty(accessKey))
            {
                if (!IsValidKey(accessKey))
                {
                    return ApiResult<T>.Failed(ApiFailure.Unauthorized, "Der Zugriffsschlüssel enthält Zeichen, die nicht gesendet werden können.");
                }

                request.Headers.TryAddWithoutValidation("Cookie", "lk_key=" + accessKey);
            }

            using var response = await _client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token).ConfigureAwait(false);
            switch (response.StatusCode)
            {
                case HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden:
                    return ApiResult<T>.Failed(ApiFailure.Unauthorized, "Die Laborkarte verlangt einen (anderen) Zugriffsschlüssel.");
                case HttpStatusCode.NotFound:
                    return ApiResult<T>.Failed(ApiFailure.NotFound, "Unter dieser Adresse gibt es keine Laborkarte (Seite nicht gefunden).");
                case >= HttpStatusCode.InternalServerError:
                    return ApiResult<T>.Failed(ApiFailure.ServerError, $"Die Laborkarte meldet einen Fehler ({(int)response.StatusCode}).");
                case not HttpStatusCode.OK:
                    return ApiResult<T>.Failed(ApiFailure.BadAnswer, $"Unerwartete Antwort der Laborkarte ({(int)response.StatusCode}).");
            }

            if (response.Content.Headers.ContentLength is > MaxAnswerBytes)
            {
                return ApiResult<T>.Failed(ApiFailure.BadAnswer, "Die Antwort der Laborkarte ist zu groß.");
            }

            var text = await ReadLimitedAsync(response.Content, timeout.Token).ConfigureAwait(false);
            if (text is null)
            {
                return ApiResult<T>.Failed(ApiFailure.BadAnswer, "Die Antwort der Laborkarte ist zu groß.");
            }

            return ApiResult<T>.Ok(parse(text));
        }
        catch (LabFormatException exception)
        {
            return ApiResult<T>.Failed(ApiFailure.BadAnswer, exception.Message);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException)
        {
            return ApiResult<T>.Failed(ApiFailure.TimedOut, "Die Laborkarte antwortet nicht rechtzeitig.");
        }
        catch (Exception exception) when (exception is HttpRequestException or IOException or InvalidOperationException)
        {
            return ApiResult<T>.Failed(ApiFailure.Unreachable, "Die Laborkarte ist nicht erreichbar.");
        }
    }

    private static async Task<string?> ReadLimitedAsync(HttpContent content, CancellationToken cancellationToken)
    {
        await using var stream = await content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
        using var memory = new MemoryStream();
        var buffer = new byte[16 * 1024];
        int read;
        while ((read = await stream.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
        {
            if (memory.Length + read > MaxAnswerBytes)
            {
                return null;
            }

            memory.Write(buffer, 0, read);
        }

        return System.Text.Encoding.UTF8.GetString(memory.GetBuffer(), 0, (int)memory.Length);
    }
}
