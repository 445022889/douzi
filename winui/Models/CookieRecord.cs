namespace winui.Models;

public sealed class CookieRecord
{
    public string Name { get; set; } = string.Empty;
    public string Value { get; set; } = string.Empty;
    public string Domain { get; set; } = ".doubao.com";
    public string Path { get; set; } = "/";
    public bool HttpOnly { get; set; }
    public bool Secure { get; set; }
    public double? ExpirationDate { get; set; }
    public string? SameSite { get; set; }
}
