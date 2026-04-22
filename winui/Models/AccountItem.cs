using Microsoft.UI;
using Microsoft.UI.Xaml.Media;

namespace winui.Models;

public sealed class AccountItem
{
    public int Id { get; set; }
    public string DoubaoId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string AvatarUrl { get; set; } = string.Empty;
    public string Status { get; set; } = "active";
    public string? LastError { get; set; }
    public string? LastKickAt { get; set; }
    public string CookiesJson { get; set; } = "[]";
    public int CookieCount { get; set; }
    public string SourceName { get; set; } = string.Empty;

    public string DisplayName => string.IsNullOrWhiteSpace(Name)
        ? (string.IsNullOrWhiteSpace(DoubaoId) ? $"账号 {Id}" : DoubaoId)
        : Name;

    public string AvatarSource => string.IsNullOrWhiteSpace(AvatarUrl)
        ? "ms-appx:///Assets/doubao_avatar.png"
        : AvatarUrl;

    public string LastKickText => string.IsNullOrWhiteSpace(LastKickAt) ? "-" : LastKickAt!;
    public bool IsPending => string.Equals(Status, "pending", StringComparison.OrdinalIgnoreCase);
    public bool IsInactive => !string.Equals(Status, "active", StringComparison.OrdinalIgnoreCase);
    public double ListOpacity => IsInactive ? 0.52 : 1.0;

    public Brush StatusBrush => IsPending
        ? new SolidColorBrush(ColorHelper.FromArgb(255, 122, 90, 248))
        : string.Equals(Status, "active", StringComparison.OrdinalIgnoreCase)
            ? new SolidColorBrush(ColorHelper.FromArgb(255, 20, 164, 77))
            : new SolidColorBrush(ColorHelper.FromArgb(255, 213, 74, 67));

    public string StatusText => IsPending
        ? "待登录"
        : string.Equals(Status, "active", StringComparison.OrdinalIgnoreCase)
            ? "可用"
            : "失效";
}
