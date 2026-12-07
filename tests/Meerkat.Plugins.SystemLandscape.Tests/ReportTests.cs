using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class ReportTests
{
    private static InfrastructureSnapshot Snapshot(string summaryJson) =>
        InfrastructureSnapshot.Empty with { Summary = LabJson.ParseSummary(summaryJson) };

    private static InfrastructureSnapshot Failing(int count, ApiFailure failure = ApiFailure.Unreachable, string message = "gone") =>
        InfrastructureSnapshot.Empty with
        {
            Summary = LabJson.ParseSummary(Samples.Summary),
            Failure = failure,
            Message = message,
            FailureCount = count,
            FailingSince = Setup.Start,
        };

    [Fact]
    public void Chip_SaysMachinesAndRunningJobs()
    {
        var (status, alerts) = InfrastructureReport.Of(Snapshot(Samples.Summary));

        Assert.Equal(new WidgetStatus("Infrastruktur", "4/5 · 3 aktiv", WidgetSeverity.Ok), status);
        Assert.Empty(alerts);
    }

    [Fact]
    public void Chip_LeavesOutJobsWhenNoneRuns()
    {
        var json = Samples.Summary.Replace("\"run\": 3", "\"run\": 0", StringComparison.Ordinal);

        Assert.Equal("4/5", InfrastructureReport.Of(Snapshot(json)).Status!.Summary);
    }

    [Fact]
    public void Chip_FollowsTheWorstAlert()
    {
        var warn = """[{"key": "k1", "severity": "warn", "title": "Disk", "text": "91 %", "since": 1796571000}, {"key": "i", "severity": "info", "title": "Note", "text": ""}]""";
        var error = """[{"key": "k1", "severity": "warn", "title": "Disk", "text": "91 %", "since": 1796571000}, {"key": "k2", "severity": "error", "title": "NAS unreachable", "text": "no ping", "since": 1796570000}]""";

        var (warnStatus, warnAlerts) = InfrastructureReport.Of(Snapshot(Samples.SummaryWithAlerts(warn)));
        var (errorStatus, errorAlerts) = InfrastructureReport.Of(Snapshot(Samples.SummaryWithAlerts(error)));

        Assert.Equal(WidgetSeverity.Warning, warnStatus!.Severity);
        Assert.Single(warnAlerts);
        Assert.Equal(WidgetSeverity.Error, errorStatus!.Severity);
        Assert.Equal([WidgetSeverity.Warning, WidgetSeverity.Error], errorAlerts.Select(alert => alert.Severity));
        Assert.Equal("NAS unreachable", errorAlerts[1].Title);
        Assert.Equal("no ping", errorAlerts[1].Detail);
        Assert.False(errorAlerts[1].Prominent);
    }

    [Fact]
    public void Alerts_AreTheSameWhileTheStateIsTheSame()
    {
        var alerts = """[{"key": "k", "severity": "error", "title": "NAS unreachable", "text": "no ping", "since": 1796570000}]""";

        var first = InfrastructureReport.Of(Snapshot(Samples.SummaryWithAlerts(alerts))).Alerts;
        var second = InfrastructureReport.Of(Snapshot(Samples.SummaryWithAlerts(alerts))).Alerts;

        Assert.Equal(first, second);
    }

    [Fact]
    public void NotSetUp_ReportsNothing()
    {
        var snapshot = InfrastructureSnapshot.Empty with { ConfigProblem = "Enter an address." };

        Assert.Equal((null, []), InfrastructureReport.Of(snapshot));
    }

    [Fact]
    public void NothingReadYet_ReportsNothing() => Assert.Null(InfrastructureReport.Of(InfrastructureSnapshot.Empty).Status);

    [Fact]
    public void AFewFailedRequests_AreNotReported()
    {
        var (status, alerts) = InfrastructureReport.Of(Failing(InfrastructureSnapshot.FailuresBeforeReporting - 1));

        Assert.Equal(WidgetSeverity.Ok, status!.Severity);
        Assert.Empty(alerts);
    }

    [Fact]
    public void ALongGoneService_IsOneQuietWarning()
    {
        var (status, alerts) = InfrastructureReport.Of(Failing(10, ApiFailure.TimedOut));

        Assert.Equal(new WidgetStatus("Infrastruktur", "nicht erreichbar", WidgetSeverity.Warning), status);
        var alert = Assert.Single(alerts);
        Assert.Equal("Laborkarte nicht erreichbar", alert.Title);
        Assert.Equal(WidgetSeverity.Warning, alert.Severity);
        Assert.False(alert.Prominent);
        Assert.Equal(Setup.Start, alert.Since);

        // Another failed request changes neither the title nor the time: the same card stays put.
        Assert.Equal(alerts, InfrastructureReport.Of(Failing(11, ApiFailure.TimedOut)).Alerts.Select(each => each with { Detail = "gone" }));
    }

    [Theory]
    [InlineData(ApiFailure.Unreachable, "Laborkarte nicht erreichbar")]
    [InlineData(ApiFailure.TimedOut, "Laborkarte nicht erreichbar")]
    [InlineData(ApiFailure.ServerError, "Laborkarte nicht erreichbar")]
    [InlineData(ApiFailure.Unauthorized, "Laborkarte: Zugriffsschlüssel abgelehnt")]
    [InlineData(ApiFailure.NotFound, "Laborkarte antwortet unerwartet")]
    [InlineData(ApiFailure.BadAnswer, "Laborkarte antwortet unerwartet")]
    public void TheTitleNamesTheKindOfTrouble(ApiFailure failure, string title) =>
        Assert.Equal(title, Assert.Single(InfrastructureReport.Of(Failing(3, failure)).Alerts).Title);
}
