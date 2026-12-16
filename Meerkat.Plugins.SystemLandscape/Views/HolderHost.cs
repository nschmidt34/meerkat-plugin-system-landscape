using Avalonia.Controls;
using Avalonia.Platform;

namespace Meerkat.Plugins.SystemLandscape.Views;

/// <summary>
/// Puts the holder of the page into the window the control is in. The holder is not made here and not destroyed
/// here: Avalonia moves it out of the window when the control leaves, for instance when another tab is chosen,
/// and in again when it returns, with the page inside.
/// </summary>
internal sealed class HolderHost(nint holder, string kind) : NativeControlHost
{
    public nint Holder { get; } = holder;

    protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent) =>
        parent.HandleDescriptor == kind ? new PlatformHandle(Holder, kind) : base.CreateNativeControlCore(parent);

    protected override void DestroyNativeControlCore(IPlatformHandle control)
    {
        if (control.Handle != Holder)
        {
            base.DestroyNativeControlCore(control);
        }
    }
}
