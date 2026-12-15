using System.Text.Json.Serialization;
using Meerkat.Abstractions;

namespace Meerkat.Plugins.SystemLandscape.Settings;

/// <summary>What settings.json holds. The access key is not part of it: it is in the secret store.</summary>
public sealed class InfrastructureSettings
{
    public const string DefaultBaseUrl = "http://127.0.0.1:8790/";
    public const int DefaultStatusSeconds = 15;
    public const int DefaultLiveSeconds = 3;
    public const int MinStatusSeconds = 5;
    public const int MaxStatusSeconds = 600;
    public const int MinLiveSeconds = 1;
    public const int MaxLiveSeconds = 30;

    public string BaseUrl { get; set; } = DefaultBaseUrl;

    /// <summary>How often the status bar is brought up to date while the panel is closed.</summary>
    public int StatusIntervalSeconds { get; set; } = DefaultStatusSeconds;

    /// <summary>How often the page is brought up to date while the panel is open.</summary>
    public int LiveIntervalSeconds { get; set; } = DefaultLiveSeconds;

    /// <summary>The page shows the lab as a city in three dimensions instead of the flat map.</summary>
    public bool View3D { get; set; }

    /// <summary>How far the mouse turns the view of the city, as a factor.</summary>
    public double Sensitivity3D { get; set; } = 1;

    /// <summary>How fast the camera moves, as a factor.</summary>
    public double Speed3D { get; set; } = 1;

    public double FieldOfView3D { get; set; } = 62;

    public bool InvertY3D { get; set; }

    public bool Labels3D { get; set; } = true;

    /// <summary>The city turns slowly by itself in the map view.</summary>
    public bool AutoRotate3D { get; set; } = true;

    [JsonIgnore]
    public TimeSpan StatusInterval => TimeSpan.FromSeconds(Math.Clamp(StatusIntervalSeconds, MinStatusSeconds, MaxStatusSeconds));

    [JsonIgnore]
    public TimeSpan LiveInterval => TimeSpan.FromSeconds(Math.Clamp(LiveIntervalSeconds, MinLiveSeconds, MaxLiveSeconds));

    /// <summary>The address of the service with a closing slash, or null if the setting is not usable.</summary>
    public Uri? BaseAddress => TryParseBaseAddress(BaseUrl, out var address, out _) ? address : null;

    /// <summary>Accepts http and https addresses without a user name or a password, with or without a closing slash.</summary>
    public static bool TryParseBaseAddress(string? text, out Uri address, out string problem)
    {
        address = null!;
        problem = string.Empty;
        var trimmed = (text ?? string.Empty).Trim();
        if (trimmed.Length == 0)
        {
            problem = "Gib die Adresse der Laborkarte ein, zum Beispiel " + DefaultBaseUrl;
            return false;
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var parsed) || (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps) || parsed.Host.Length == 0)
        {
            problem = "Die Adresse muss mit http:// oder https:// beginnen.";
            return false;
        }

        if (parsed.UserInfo.Length > 0)
        {
            problem = "Die Adresse darf keinen Benutzernamen und kein Passwort enthalten; den Zugriffsschlüssel gibst du getrennt ein.";
            return false;
        }

        if (parsed.Query.Length > 0 || parsed.Fragment.Length > 0)
        {
            problem = "Die Adresse darf keine Parameter enthalten; den Zugriffsschlüssel gibst du getrennt ein.";
            return false;
        }

        var builder = new UriBuilder(parsed);
        if (!builder.Path.EndsWith('/'))
        {
            builder.Path += "/";
        }

        address = builder.Uri;
        return true;
    }

    /// <summary>A settings file written by hand may say null or leave things out.</summary>
    internal InfrastructureSettings Completed()
    {
        BaseUrl ??= DefaultBaseUrl;
        Sensitivity3D = double.IsFinite(Sensitivity3D) ? Math.Clamp(Sensitivity3D, 0.1, 4) : 1;
        Speed3D = double.IsFinite(Speed3D) ? Math.Clamp(Speed3D, 0.1, 5) : 1;
        FieldOfView3D = double.IsFinite(FieldOfView3D) ? Math.Clamp(FieldOfView3D, 35, 110) : 62;
        return this;
    }
}

/// <summary>The settings of the widget, and the access key, shared by what runs and what is set up.</summary>
public sealed class InfrastructureSettingsSource
{
    /// <summary>Where the access key is kept in the secret store.</summary>
    public const string SecretKey = InfrastructureWidget.WidgetId + "/access-key";

    private readonly IWidgetSettingsStore _store;
    private readonly IWidgetSecretStore _secrets;
    private InfrastructureSettings? _current;
    private Task<string?>? _key;

    public InfrastructureSettingsSource(IWidgetSettingsStore store, IWidgetSecretStore secrets)
    {
        _store = store;
        _secrets = secrets;
        store.Reloaded += (_, _) =>
        {
            _current = null;
            _key = null;
            Changed?.Invoke(this, EventArgs.Empty);
        };
    }

    /// <summary>Raised when the user changed something, or the settings file was edited.</summary>
    public event EventHandler? Changed;

    public InfrastructureSettings Current => _current ??= _store.Load<InfrastructureSettings>(InfrastructureWidget.WidgetId).Completed();

    /// <summary>The stored key, if any. The secret store may take long (a locked keyring asks first), so it is read once, away from the UI thread.</summary>
    public Task<string?> ReadKeyAsync() => _key ??= Task.Run(ReadKey);

    public void Update(Action<InfrastructureSettings> change)
    {
        var settings = Current;
        change(settings);
        _store.Save(InfrastructureWidget.WidgetId, settings);
        Changed?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>Saves a setting that does not change what is asked of the service (the way the page looks): nobody is told, nothing is fetched again.</summary>
    public void UpdateQuietly(Action<InfrastructureSettings> change)
    {
        var settings = Current;
        change(settings);
        _store.Save(InfrastructureWidget.WidgetId, settings);
    }

    public void WriteKey(string key)
    {
        _secrets.Write(SecretKey, key);
        _key = Task.FromResult<string?>(key);
        Changed?.Invoke(this, EventArgs.Empty);
    }

    public void DeleteKey()
    {
        _secrets.Delete(SecretKey);
        _key = Task.FromResult<string?>(null);
        Changed?.Invoke(this, EventArgs.Empty);
    }

    private string? ReadKey()
    {
        try
        {
            return _secrets.Read(SecretKey);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            // A secret store that cannot be read is no reason to stop looking; the service will say if it needs the key.
            return null;
        }
    }
}
