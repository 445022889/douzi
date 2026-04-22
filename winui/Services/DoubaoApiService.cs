using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using winui.Models;

namespace winui.Services;

public sealed class DoubaoApiService
{
    private const string Aid = "497858";
    private const string PassportSdkVersion = "4.1.5";
    private const string UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36";

    public List<CookieRecord> NormalizeCookies(string jsonText)
    {
        if (string.IsNullOrWhiteSpace(jsonText))
        {
            throw new InvalidOperationException("Cookie JSON 为空");
        }

        using var doc = JsonDocument.Parse(jsonText);
        JsonElement listElement;
        if (doc.RootElement.ValueKind == JsonValueKind.Array)
        {
            listElement = doc.RootElement;
        }
        else if (doc.RootElement.TryGetProperty("cookies", out var cookiesProp) && cookiesProp.ValueKind == JsonValueKind.Array)
        {
            listElement = cookiesProp;
        }
        else if (doc.RootElement.TryGetProperty("data", out var dataProp) && dataProp.ValueKind == JsonValueKind.Array)
        {
            listElement = dataProp;
        }
        else
        {
            throw new InvalidOperationException("不支持的 Cookie JSON 格式");
        }

        var result = new List<CookieRecord>();
        foreach (var item in listElement.EnumerateArray())
        {
            if (!item.TryGetProperty("name", out var nameProp))
            {
                continue;
            }

            var cookie = new CookieRecord
            {
                Name = nameProp.GetString() ?? string.Empty,
                Value = item.TryGetProperty("value", out var valueProp) ? valueProp.ToString() : string.Empty,
                Domain = item.TryGetProperty("domain", out var domainProp) ? (domainProp.GetString() ?? ".doubao.com") : ".doubao.com",
                Path = item.TryGetProperty("path", out var pathProp) ? (pathProp.GetString() ?? "/") : "/",
                HttpOnly = item.TryGetProperty("httpOnly", out var httpOnlyProp) && httpOnlyProp.ValueKind == JsonValueKind.True,
                Secure = item.TryGetProperty("secure", out var secureProp) && secureProp.ValueKind == JsonValueKind.True,
                SameSite = item.TryGetProperty("sameSite", out var sameSiteProp) ? sameSiteProp.ToString() : null,
            };

            if (item.TryGetProperty("expirationDate", out var expirationProp) && expirationProp.TryGetDouble(out var expiration))
            {
                cookie.ExpirationDate = expiration;
            }
            else if (item.TryGetProperty("expires", out var expiresProp) && expiresProp.TryGetDouble(out expiration))
            {
                cookie.ExpirationDate = expiration;
            }

            if (!string.IsNullOrWhiteSpace(cookie.Name))
            {
                result.Add(cookie);
            }
        }

        if (result.Count == 0)
        {
            throw new InvalidOperationException("没有识别到有效 Cookie");
        }

        return result;
    }

    public async Task<DoubaoAccountProfile> FetchAccountInfoAsync(IReadOnlyList<CookieRecord> cookies)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get,
            "https://www.doubao.com/passport/account/info/v2/?aid=497858&account_sdk_source=web&sdk_version=2.2.11-doubao.0");
        PrepareHeaders(request, cookies, "https://www.doubao.com/flow-account/setting-flow-web?biz_name=doubao");

        using var client = CreateClient();
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"读取账号信息失败：HTTP {(int)response.StatusCode} {text}");
        }

        using var json = JsonDocument.Parse(text);
        if (!json.RootElement.TryGetProperty("message", out var messageProp) || messageProp.GetString() != "success")
        {
            throw new InvalidOperationException($"读取账号信息失败：{text}");
        }

        var data = json.RootElement.GetProperty("data");
        var doubaoId = data.TryGetProperty("user_id_str", out var idProp)
            ? idProp.GetString()
            : data.TryGetProperty("user_id", out var idNumProp)
                ? idNumProp.ToString()
                : data.TryGetProperty("sec_user_id", out var secIdProp)
                    ? secIdProp.GetString()
                    : null;

        if (string.IsNullOrWhiteSpace(doubaoId))
        {
            throw new InvalidOperationException("当前 Cookie 无法正确获取豆包号 / User ID");
        }

        return new DoubaoAccountProfile
        {
            DoubaoId = doubaoId!,
            SecUserId = data.TryGetProperty("sec_user_id", out var secProp) ? (secProp.GetString() ?? string.Empty) : string.Empty,
            Name = data.TryGetProperty("name", out var nameProp) ? (nameProp.GetString() ?? string.Empty) : string.Empty,
            ScreenName = data.TryGetProperty("screen_name", out var screenNameProp) ? (screenNameProp.GetString() ?? string.Empty) : string.Empty,
            AvatarUrl = data.TryGetProperty("avatar_url", out var avatarProp) ? (avatarProp.GetString() ?? string.Empty) : string.Empty,
        };
    }

    private static HttpClient CreateClient()
    {
        return new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(25),
        };
    }

    private static void PrepareHeaders(HttpRequestMessage request, IReadOnlyList<CookieRecord> cookies, string referer)
    {
        request.Headers.TryAddWithoutValidation("User-Agent", UserAgent);
        request.Headers.TryAddWithoutValidation("Accept", "application/json, text/plain, */*");
        request.Headers.TryAddWithoutValidation("Origin", "https://www.doubao.com");
        request.Headers.TryAddWithoutValidation("Referer", referer);
        request.Headers.TryAddWithoutValidation("Cookie", BuildCookieHeader(cookies));
        request.Headers.TryAddWithoutValidation("Agw-Js-Conv", "str");
    }

    private static string BuildCookieHeader(IReadOnlyList<CookieRecord> cookies)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var parts = new List<string>();
        foreach (var cookie in cookies)
        {
            if (string.IsNullOrWhiteSpace(cookie.Name) || !seen.Add(cookie.Name))
            {
                continue;
            }
            parts.Add($"{cookie.Name}={cookie.Value}");
        }
        return string.Join("; ", parts);
    }
}
