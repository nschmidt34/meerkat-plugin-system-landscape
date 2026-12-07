using System.ComponentModel;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Meerkat.Plugins.SystemLandscape.Settings;

namespace Meerkat.Plugins.SystemLandscape.Views;

public partial class InfrastructureSettingsView : UserControl
{
    private InfrastructureSettingsPageViewModel? _viewModel;

    public InfrastructureSettingsView()
    {
        InitializeComponent();
        DataContextChanged += (_, _) => Follow(DataContext as InfrastructureSettingsPageViewModel);
    }

    // The access key is not bound: it only travels from the box to the page, never back into it.
    private void OnKeyChanged(object? sender, TextChangedEventArgs e)
    {
        if (DataContext is InfrastructureSettingsPageViewModel viewModel)
        {
            viewModel.AccessKey = KeyBox.Text ?? string.Empty;
        }
    }

    private void OnKeyEntered(object? sender, RoutedEventArgs e) => (DataContext as InfrastructureSettingsPageViewModel)?.StoreKeyCommand.Execute(null);

    private void OnKeyKey(object? sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
        {
            OnKeyEntered(sender, e);
        }
    }

    private void OnUrlEntered(object? sender, RoutedEventArgs e) => (DataContext as InfrastructureSettingsPageViewModel)?.StoreUrlCommand.Execute(null);

    private void OnUrlKey(object? sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
        {
            OnUrlEntered(sender, e);
        }
    }

    private void OnIntervalEntered(object? sender, RoutedEventArgs e) => (DataContext as InfrastructureSettingsPageViewModel)?.StoreIntervalsCommand.Execute(null);

    private void OnIntervalKey(object? sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
        {
            OnIntervalEntered(sender, e);
        }
    }

    private void Follow(InfrastructureSettingsPageViewModel? viewModel)
    {
        if (_viewModel is not null)
        {
            _viewModel.PropertyChanged -= OnViewModelChanged;
        }

        _viewModel = viewModel;
        if (viewModel is not null)
        {
            viewModel.PropertyChanged += OnViewModelChanged;
        }
    }

    // The page empties the key once it is stored; the box has to follow.
    private void OnViewModelChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(InfrastructureSettingsPageViewModel.AccessKey)
            && _viewModel is { AccessKey.Length: 0 }
            && !string.IsNullOrEmpty(KeyBox.Text))
        {
            KeyBox.Text = string.Empty;
        }
    }
}
