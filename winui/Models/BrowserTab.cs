using Microsoft.UI.Xaml;

namespace winui.Models;

public sealed class BrowserTab
{
    public required string Id { get; init; }
    public int? AccountId { get; init; }
    public required string Title { get; set; }
    public required string InitialUrl { get; init; }
    public required FrameworkElement Content { get; init; }
    public bool IsHome { get; init; }
    public bool CanClose => !IsHome;
}
