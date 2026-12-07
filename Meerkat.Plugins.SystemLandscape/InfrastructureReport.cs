using Meerkat.Abstractions;
using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Model;

namespace Meerkat.Plugins.SystemLandscape;

/// <summary>What the status bar and the cards say.</summary>
public static class InfrastructureReport
{
    public const string Label = "Infrastruktur";

    public const string UnreachableTitle = "Laborkarte nicht erreichbar";
    public const string RefusedTitle = "Laborkarte: Zugriffsschlüssel abgelehnt";
    public const string UnexpectedTitle = "Laborkarte antwortet unerwartet";

    public static (WidgetStatus? Status, IReadOnlyList<WidgetAlert> Alerts) Of(InfrastructureSnapshot snapshot)
    {
        // Not set up: nothing to report, and nothing to nag about; the page says what is missing.
        if (!snapshot.IsConfigured)
        {
            return (null, []);
        }

        if (snapshot.IsUnreachable)
        {
            var title = snapshot.Failure switch
            {
                ApiFailure.Unauthorized => RefusedTitle,
                ApiFailure.NotFound or ApiFailure.BadAnswer => UnexpectedTitle,
                _ => UnreachableTitle,
            };
            var since = snapshot.FailingSince ?? DateTimeOffset.UtcNow;

            // One quiet warning, only counted by the status bar; it does not get a card of its own.
            return (
                new WidgetStatus(Label, "nicht erreichbar", WidgetSeverity.Warning),
                [new WidgetAlert(WidgetSeverity.Warning, title, snapshot.Message, since)]);
        }

        if (snapshot.Summary is not { } summary)
        {
            return (null, []);
        }

        var alerts = summary.Alerts
            .Where(alert => alert.Level != AlertLevel.Info)
            .Select(alert => new WidgetAlert(
                alert.Level == AlertLevel.Error ? WidgetSeverity.Error : WidgetSeverity.Warning,
                alert.Title,
                alert.Text,
                alert.Since))
            .ToList();
        var severity = alerts.Any(alert => alert.Severity == WidgetSeverity.Error) ? WidgetSeverity.Error
            : alerts.Count > 0 ? WidgetSeverity.Warning
            : WidgetSeverity.Ok;
        return (new WidgetStatus(Label, SummaryText(summary), severity), alerts);
    }

    /// <summary>"4/8 · 3 aktiv": machines that answer, of all, and the jobs that are running.</summary>
    public static string SummaryText(LabSummary summary) =>
        summary.Jobs.Run > 0
            ? $"{summary.HostsOnline}/{summary.HostsTotal} · {summary.Jobs.Run} aktiv"
            : $"{summary.HostsOnline}/{summary.HostsTotal}";
}
