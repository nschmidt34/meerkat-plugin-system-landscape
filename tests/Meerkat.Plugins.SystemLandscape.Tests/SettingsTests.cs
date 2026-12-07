using Meerkat.Plugins.SystemLandscape.Api;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape.Tests;

public class SettingsTests
{
    [Theory]
    [InlineData("http://127.0.0.1:8790/", "http://127.0.0.1:8790/")]
    [InlineData("http://127.0.0.1:8790", "http://127.0.0.1:8790/")]
    [InlineData("  https://lab.example/map  ", "https://lab.example/map/")]
    [InlineData("https://lab.example/sub/path/", "https://lab.example/sub/path/")]
    public void Address_IsNormalizedWithAClosingSlash(string text, string expected)
    {
        Assert.True(InfrastructureSettings.TryParseBaseAddress(text, out var address, out var problem));
        Assert.Equal(expected, address.ToString());
        Assert.Equal(string.Empty, problem);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("lab.example")]
    [InlineData("ftp://lab.example/")]
    [InlineData("file:///tmp/")]
    [InlineData("javascript:alert(1)")]
    [InlineData("http://")]
    [InlineData("https://user:secret@lab.example/")]
    [InlineData("https://lab.example/?key=secret")]
    [InlineData("https://lab.example/#frag")]
    public void Address_ThatIsNotUsable_IsRefusedWithAReason(string? text)
    {
        Assert.False(InfrastructureSettings.TryParseBaseAddress(text, out _, out var problem));
        Assert.NotEmpty(problem);
        Assert.DoesNotContain("secret", problem, StringComparison.Ordinal);
    }

    [Fact]
    public void Defaults_AreLocalAndTheTimesOfTheTask()
    {
        var settings = new InfrastructureSettings();

        Assert.Equal("http://127.0.0.1:8790/", settings.BaseUrl);
        Assert.Equal(TimeSpan.FromSeconds(15), settings.StatusInterval);
        Assert.Equal(TimeSpan.FromSeconds(3), settings.LiveInterval);
    }

    [Fact]
    public void Intervals_AreKeptInBounds()
    {
        var settings = new InfrastructureSettings { StatusIntervalSeconds = 0, LiveIntervalSeconds = -5 };
        Assert.Equal(TimeSpan.FromSeconds(InfrastructureSettings.MinStatusSeconds), settings.StatusInterval);
        Assert.Equal(TimeSpan.FromSeconds(InfrastructureSettings.MinLiveSeconds), settings.LiveInterval);

        settings = new InfrastructureSettings { StatusIntervalSeconds = int.MaxValue, LiveIntervalSeconds = 100000 };
        Assert.Equal(TimeSpan.FromSeconds(InfrastructureSettings.MaxStatusSeconds), settings.StatusInterval);
        Assert.Equal(TimeSpan.FromSeconds(InfrastructureSettings.MaxLiveSeconds), settings.LiveInterval);
    }

    [Fact]
    public void ASettingsFileWrittenByHand_MayLeaveThingsOut()
    {
        var setup = new Setup();
        setup.Store.EditFile("""{"BaseUrl": null}""");

        Assert.Equal(InfrastructureSettings.DefaultBaseUrl, setup.Source.Current.BaseUrl);
        setup.Store.EditFile("{}");
        Assert.Equal(15, setup.Source.Current.StatusIntervalSeconds);
    }

    [Fact]
    public async Task TheKey_GoesToTheSecretStoreAndNeverIntoTheSettings()
    {
        var setup = new Setup();
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;
        Assert.False(page.HasStoredKey);

        page.AccessKey = "s3cr3t-key_value";
        page.StoreKeyCommand.Execute(null);

        Assert.Equal("s3cr3t-key_value", setup.Secrets.Stored["system-landscape/access-key"]);
        Assert.True(page.HasStoredKey);
        Assert.Equal(string.Empty, page.AccessKey);
        Assert.True(page.ShowStoredKeyPlaceholder);
        Assert.DoesNotContain("s3cr3t", setup.Store.Text, StringComparison.Ordinal);
        Assert.DoesNotContain("s3cr3t", page.KeyMessage, StringComparison.Ordinal);

        // The widget asks with the key, from the store.
        setup.Overlay.Show(true, false);
        setup.Controller.Start();
        await setup.Controller.TickAsync();
        Assert.Equal("s3cr3t-key_value", setup.Api.SummaryCalls.Single().Key);

        page.RemoveKeyCommand.Execute(null);
        Assert.Empty(setup.Secrets.Stored);
        Assert.False(page.HasStoredKey);
    }

    [Theory]
    [InlineData("has space")]
    [InlineData("semi;colon")]
    [InlineData("com,ma")]
    [InlineData("quo\"te")]
    [InlineData("back\\slash")]
    [InlineData("new\nline")]
    [InlineData("ümlaut")]
    public async Task AKeyThatCannotBeSentInACookie_IsNotStored(string key)
    {
        var setup = new Setup();
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;

        page.AccessKey = key;
        page.StoreKeyCommand.Execute(null);

        Assert.Empty(setup.Secrets.Stored);
        Assert.True(page.KeyMessageIsProblem);
        Assert.DoesNotContain(key, page.KeyMessage, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnEmptyKeyBox_KeepsTheStoredKey()
    {
        var setup = new Setup();
        setup.Secrets.Write("system-landscape/access-key", "stored-key");
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;

        page.StoreKeyCommand.Execute(null);

        Assert.True(page.HasStoredKey);
        Assert.True(page.ShowStoredKeyPlaceholder);
        Assert.Equal("stored-key", setup.Secrets.Stored["system-landscape/access-key"]);
    }

    [Fact]
    public async Task TheAddress_IsStoredOnlyWhenItIsValid()
    {
        var setup = new Setup();
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;

        page.BaseUrl = "ftp://lab.example/";
        page.StoreUrlCommand.Execute(null);
        Assert.True(page.HasUrlProblem);
        Assert.Equal("http://127.0.0.1:8790/", setup.Store.Saved.BaseUrl);

        page.BaseUrl = " https://lab.example:8443/ ";
        page.StoreUrlCommand.Execute(null);
        Assert.False(page.HasUrlProblem);
        Assert.Equal("https://lab.example:8443/", setup.Store.Saved.BaseUrl);
    }

    [Fact]
    public async Task TheIntervals_AreStoredOnlyWhenTheyAreNumbersInBounds()
    {
        var setup = new Setup();
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;

        foreach (var (status, live) in new[] { ("4", "3"), ("15", "0"), ("15", "31"), ("abc", "3"), ("15", "-1"), ("", "3"), ("601", "3") })
        {
            page.StatusSeconds = status;
            page.LiveSeconds = live;
            page.StoreIntervalsCommand.Execute(null);
            Assert.True(page.HasIntervalProblem, $"{status}/{live}");
            Assert.Equal(15, setup.Store.Saved.StatusIntervalSeconds);
        }

        page.StatusSeconds = "30";
        page.LiveSeconds = "2";
        page.StoreIntervalsCommand.Execute(null);
        Assert.False(page.HasIntervalProblem);
        Assert.Equal((30, 2), (setup.Store.Saved.StatusIntervalSeconds, setup.Store.Saved.LiveIntervalSeconds));
    }

    [Fact]
    public async Task TheTest_SaysWhatTheServiceAnswered()
    {
        var setup = new Setup();
        var page = new InfrastructureSettingsPageViewModel(setup.Source, setup.Api, setup.CardSetup);
        await page.Initialization;

        await page.TestCommand.ExecuteAsync(null);
        Assert.False(page.TestFailed);
        Assert.Equal("Verbunden: 4 von 5 Rechnern erreichbar, 3 Aufträge aktiv.", page.TestMessage);

        setup.Api.Fail(ApiFailure.Unauthorized, "Die Laborkarte verlangt einen (anderen) Zugriffsschlüssel.");
        await page.TestCommand.ExecuteAsync(null);
        Assert.True(page.TestFailed);
        Assert.Equal("Die Laborkarte verlangt einen (anderen) Zugriffsschlüssel.", page.TestMessage);
        Assert.False(page.IsTesting);
    }
}
