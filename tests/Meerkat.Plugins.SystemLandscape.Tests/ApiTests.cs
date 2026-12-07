using System.Net;
using System.Net.Sockets;
using System.Text;
using Meerkat.Plugins.SystemLandscape.Api;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class ApiTests
{
    private static readonly Uri Base = new("http://127.0.0.1:8790/");

    private sealed class Stub(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = [];

        public List<string> Cookies { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request);
            Cookies.Add(request.Headers.TryGetValues("Cookie", out var values) ? string.Join(";", values) : string.Empty);
            return answer(request, cancellationToken);
        }
    }

    private static HttpResponseMessage Text(HttpStatusCode code, string body) => new(code) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private static Stub Answering(HttpStatusCode code, string body) => new((_, _) => Task.FromResult(Text(code, body)));

    [Fact]
    public async Task Summary_IsFetchedWithGetFromTheRightAddress()
    {
        var stub = Answering(HttpStatusCode.OK, Samples.Summary);
        using var api = new HttpLaborkarteApi(stub);

        var result = await api.GetSummaryAsync(new Uri("http://127.0.0.1:8790/lab/"), null, CancellationToken.None);

        Assert.True(result.IsOk);
        Assert.Equal(8, result.Value!.Nodes.Count);
        var request = Assert.Single(stub.Requests);
        Assert.Equal(HttpMethod.Get, request.Method);
        Assert.Equal("http://127.0.0.1:8790/lab/api/summary", request.RequestUri!.ToString());
        Assert.Equal(string.Empty, stub.Cookies[0]);
    }

    [Fact]
    public async Task Topology_IsFetchedFromItsOwnPath()
    {
        var stub = Answering(HttpStatusCode.OK, Samples.Topology);
        using var api = new HttpLaborkarteApi(stub);

        var result = await api.GetTopologyAsync(Base, null, CancellationToken.None);

        Assert.True(result.IsOk);
        Assert.Equal("/api/topology", stub.Requests.Single().RequestUri!.AbsolutePath);
    }

    [Fact]
    public async Task TheKey_TravelsInACookieAndNeverInTheAddress()
    {
        var stub = Answering(HttpStatusCode.OK, Samples.Summary);
        using var api = new HttpLaborkarteApi(stub);

        await api.GetSummaryAsync(Base, "abc-DEF_123", CancellationToken.None);

        Assert.Equal("lk_key=abc-DEF_123", stub.Cookies[0]);
        Assert.DoesNotContain("abc-DEF_123", stub.Requests[0].RequestUri!.ToString(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("has space")]
    [InlineData("a;b")]
    [InlineData("a\r\nX-Evil: 1")]
    public async Task AKeyThatCouldSpoilTheHeader_SendsNothing(string key)
    {
        var stub = Answering(HttpStatusCode.OK, Samples.Summary);
        using var api = new HttpLaborkarteApi(stub);

        var result = await api.GetSummaryAsync(Base, key, CancellationToken.None);

        Assert.Equal(ApiFailure.Unauthorized, result.Failure);
        Assert.Empty(stub.Requests);
        Assert.DoesNotContain(key, result.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, ApiFailure.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden, ApiFailure.Unauthorized)]
    [InlineData(HttpStatusCode.NotFound, ApiFailure.NotFound)]
    [InlineData(HttpStatusCode.InternalServerError, ApiFailure.ServerError)]
    [InlineData(HttpStatusCode.BadGateway, ApiFailure.ServerError)]
    [InlineData(HttpStatusCode.Redirect, ApiFailure.BadAnswer)]
    [InlineData(HttpStatusCode.NoContent, ApiFailure.BadAnswer)]
    public async Task AnErrorStatus_BecomesAFailureWithoutTheKeyInIt(HttpStatusCode code, ApiFailure expected)
    {
        using var api = new HttpLaborkarteApi(Answering(code, "<h1>no</h1>"));

        var result = await api.GetSummaryAsync(Base, "topsecretkey", CancellationToken.None);

        Assert.Equal(expected, result.Failure);
        Assert.False(result.IsOk);
        Assert.NotEmpty(result.Message);
        Assert.DoesNotContain("topsecretkey", result.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("")]
    [InlineData("<html>")]
    [InlineData("[1,2,3]")]
    public async Task AnAnswerThatIsNoSummary_IsABadAnswer(string body)
    {
        using var api = new HttpLaborkarteApi(Answering(HttpStatusCode.OK, body));

        var result = await api.GetSummaryAsync(Base, null, CancellationToken.None);

        Assert.Equal(ApiFailure.BadAnswer, result.Failure);
    }

    [Fact]
    public async Task AnAnswerThatIsTooBig_IsNotRead()
    {
        var huge = new string(' ', HttpLaborkarteApi.MaxAnswerBytes + 10);
        using var api = new HttpLaborkarteApi(Answering(HttpStatusCode.OK, huge));

        var result = await api.GetSummaryAsync(Base, null, CancellationToken.None);

        Assert.Equal(ApiFailure.BadAnswer, result.Failure);
    }

    [Fact]
    public async Task ANetworkError_IsUnreachable()
    {
        using var api = new HttpLaborkarteApi(new Stub((_, _) => throw new HttpRequestException("Connection refused (127.0.0.1:8790) key=topsecretkey")));

        var result = await api.GetSummaryAsync(Base, "topsecretkey", CancellationToken.None);

        Assert.Equal(ApiFailure.Unreachable, result.Failure);
        Assert.DoesNotContain("topsecretkey", result.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnAnswerThatNeverComes_IsATimeoutNotAHang()
    {
        using var api = new HttpLaborkarteApi(new Stub((_, _) => throw new TaskCanceledException("timed out")));

        var result = await api.GetSummaryAsync(Base, null, CancellationToken.None);

        Assert.Equal(ApiFailure.TimedOut, result.Failure);
    }

    [Fact]
    public async Task WhenTheCallerCancels_TheCancellationPassesThrough()
    {
        using var source = new CancellationTokenSource();
        using var api = new HttpLaborkarteApi(new Stub(async (_, token) =>
        {
            await Task.Delay(Timeout.Infinite, token);
            return Text(HttpStatusCode.OK, "{}");
        }));
        var pending = api.GetSummaryAsync(Base, null, source.Token);

        await source.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => pending);
    }

    [Fact]
    public async Task OnTheWire_ItIsOneGetWithTheKeyInTheCookie()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var served = Task.Run(async () =>
        {
            using var client = await listener.AcceptTcpClientAsync();
            var stream = client.GetStream();
            var buffer = new byte[8192];
            var read = await stream.ReadAsync(buffer);
            var body = Encoding.UTF8.GetBytes(Samples.Summary);
            var head = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n");
            await stream.WriteAsync(head);
            await stream.WriteAsync(body);
            return Encoding.ASCII.GetString(buffer, 0, read);
        });
        using var api = new HttpLaborkarteApi();

        var result = await api.GetSummaryAsync(new Uri($"http://127.0.0.1:{port}/"), "wirekey123", CancellationToken.None);
        var request = await served.WaitAsync(TimeSpan.FromSeconds(10));

        Assert.True(result.IsOk);
        Assert.StartsWith("GET /api/summary HTTP/1.1\r\n", request, StringComparison.Ordinal);
        Assert.Contains("\r\nCookie: lk_key=wirekey123\r\n", request, StringComparison.Ordinal);
        Assert.DoesNotContain("wirekey123 ", request.Split("\r\n")[0], StringComparison.Ordinal);
        listener.Stop();
    }

    [Fact]
    public async Task ARefusedConnection_IsUnreachableAndFast()
    {
        // A port that nothing listens on: the loopback answers with a refusal at once.
        int port;
        using (var probe = new TcpListener(IPAddress.Loopback, 0))
        {
            probe.Start();
            port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
        }

        using var api = new HttpLaborkarteApi();
        var started = DateTime.UtcNow;

        var result = await api.GetSummaryAsync(new Uri($"http://127.0.0.1:{port}/"), null, CancellationToken.None);

        Assert.Equal(ApiFailure.Unreachable, result.Failure);
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(4));
    }

    [Theory]
    [InlineData("abc", true)]
    [InlineData("A-b_c.d~e=f/g+h", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("a b", false)]
    [InlineData("tab\there", false)]
    public void KeyCheck(string? key, bool valid) => Assert.Equal(valid, HttpLaborkarteApi.IsValidKey(key));
}
