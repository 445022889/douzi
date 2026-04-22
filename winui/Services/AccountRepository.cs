using System.Text.Json;
using Microsoft.Data.Sqlite;
using winui.Models;

namespace winui.Services;

public sealed class AccountRepository
{
    private const string DbFileName = "doubao-manager.sqlite";

    public string DatabasePath => ResolveDatabasePath();

    public List<AccountItem> ListAccounts()
    {
        EnsureSchema();

        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, doubao_id, name, avatar_url, status, last_error, last_kick_at, cookies_json, cookie_count, source_name
            FROM accounts
            ORDER BY created_at DESC, id DESC
            """;

        using var reader = command.ExecuteReader();
        var rows = new List<AccountItem>();
        while (reader.Read())
        {
            rows.Add(new AccountItem
            {
                Id = reader.GetInt32(0),
                DoubaoId = reader.IsDBNull(1) ? string.Empty : reader.GetString(1),
                Name = reader.IsDBNull(2) ? string.Empty : reader.GetString(2),
                AvatarUrl = reader.IsDBNull(3) ? string.Empty : reader.GetString(3),
                Status = reader.IsDBNull(4) ? "active" : reader.GetString(4),
                LastError = reader.IsDBNull(5) ? null : reader.GetString(5),
                LastKickAt = reader.IsDBNull(6) ? null : reader.GetString(6),
                CookiesJson = reader.IsDBNull(7) ? "[]" : reader.GetString(7),
                CookieCount = reader.IsDBNull(8) ? 0 : reader.GetInt32(8),
                SourceName = reader.IsDBNull(9) ? string.Empty : reader.GetString(9),
            });
        }

        return rows;
    }

    public AccountItem? GetAccount(int id)
    {
        return ListAccounts().FirstOrDefault(item => item.Id == id);
    }

    public List<CookieRecord> GetCookies(int id)
    {
        var account = GetAccount(id);
        return ParseCookies(account?.CookiesJson);
    }

    public AccountItem CreatePendingLoginAccount(string sourceName = "WinUI 新浏览器登录")
    {
        EnsureSchema();

        using var connection = OpenConnection();
        var pendingId = $"pending-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}-{Guid.NewGuid().ToString("N")[..6]}";

        using (var insert = connection.CreateCommand())
        {
            insert.CommandText = """
                INSERT INTO accounts (
                    doubao_id, sec_user_id, name, screen_name, avatar_url, cookies_json,
                    cookie_count, source_name, auto_kick_enabled, status, last_error,
                    last_account_sync, last_device_sync, last_kick_at, updated_at
                ) VALUES (
                    $doubaoId, '', $name, '', '', '[]',
                    0, $sourceName, 1, 'pending', '等待浏览器登录',
                    NULL, NULL, NULL, datetime('now')
                )
                """;
            insert.Parameters.AddWithValue("$doubaoId", pendingId);
            insert.Parameters.AddWithValue("$name", "待登录账号");
            insert.Parameters.AddWithValue("$sourceName", sourceName);
            insert.ExecuteNonQuery();
        }

        var id = LastInsertRowId(connection);
        return GetAccount(id)!;
    }

    public AccountItem UpsertAccountFromCookies(
        IReadOnlyList<CookieRecord> cookies,
        DoubaoAccountProfile profile,
        string sourceName,
        int? pendingAccountId = null)
    {
        EnsureSchema();
        using var connection = OpenConnection();

        var cookiesJson = JsonSerializer.Serialize(cookies);
        var name = !string.IsNullOrWhiteSpace(profile.ScreenName)
            ? profile.ScreenName
            : (!string.IsNullOrWhiteSpace(profile.Name) ? profile.Name : profile.DoubaoId);

        using var transaction = connection.BeginTransaction();

        var duplicateId = FindAccountIdByDoubaoId(connection, profile.DoubaoId, pendingAccountId);
        if (duplicateId.HasValue)
        {
            UpdateAccountRow(connection, duplicateId.Value, cookiesJson, cookies.Count, sourceName, profile, name, "active", null);
            if (pendingAccountId.HasValue && pendingAccountId.Value != duplicateId.Value)
            {
                DeleteAccountInternal(connection, pendingAccountId.Value);
            }
            transaction.Commit();
            return GetAccount(duplicateId.Value)!;
        }

        if (pendingAccountId.HasValue)
        {
            UpdatePendingRow(connection, pendingAccountId.Value, cookiesJson, cookies.Count, sourceName, profile, name);
            transaction.Commit();
            return GetAccount(pendingAccountId.Value)!;
        }

        using (var insert = connection.CreateCommand())
        {
            insert.CommandText = """
                INSERT INTO accounts (
                    doubao_id, sec_user_id, name, screen_name, avatar_url, cookies_json,
                    cookie_count, source_name, auto_kick_enabled, status, last_error,
                    last_account_sync, updated_at
                ) VALUES (
                    $doubaoId, $secUserId, $name, $screenName, $avatarUrl, $cookiesJson,
                    $cookieCount, $sourceName, 1, 'active', NULL,
                    datetime('now'), datetime('now')
                )
                """;
            insert.Parameters.AddWithValue("$doubaoId", profile.DoubaoId);
            insert.Parameters.AddWithValue("$secUserId", profile.SecUserId);
            insert.Parameters.AddWithValue("$name", name);
            insert.Parameters.AddWithValue("$screenName", profile.ScreenName);
            insert.Parameters.AddWithValue("$avatarUrl", profile.AvatarUrl);
            insert.Parameters.AddWithValue("$cookiesJson", cookiesJson);
            insert.Parameters.AddWithValue("$cookieCount", cookies.Count);
            insert.Parameters.AddWithValue("$sourceName", sourceName);
            insert.ExecuteNonQuery();
        }

        var id = LastInsertRowId(connection);
        transaction.Commit();
        return GetAccount(id)!;
    }

    public void UpdateCookiesOnly(int accountId, IReadOnlyList<CookieRecord> cookies, string? sourceName = null)
    {
        EnsureSchema();
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE accounts
            SET cookies_json = $cookiesJson,
                cookie_count = $cookieCount,
                source_name = COALESCE($sourceName, source_name),
                updated_at = datetime('now')
            WHERE id = $id
            """;
        command.Parameters.AddWithValue("$cookiesJson", JsonSerializer.Serialize(cookies));
        command.Parameters.AddWithValue("$cookieCount", cookies.Count);
        command.Parameters.AddWithValue("$sourceName", (object?)sourceName ?? DBNull.Value);
        command.Parameters.AddWithValue("$id", accountId);
        command.ExecuteNonQuery();
    }

    public void MarkAccountError(int accountId, string message)
    {
        EnsureSchema();
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE accounts
            SET status = 'error',
                last_error = $message,
                updated_at = datetime('now')
            WHERE id = $id
            """;
        command.Parameters.AddWithValue("$message", message);
        command.Parameters.AddWithValue("$id", accountId);
        command.ExecuteNonQuery();
    }

    public void DeleteAccount(int accountId)
    {
        EnsureSchema();
        using var connection = OpenConnection();
        DeleteAccountInternal(connection, accountId);
    }

    public static List<CookieRecord> ParseCookies(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<CookieRecord>>(json) ?? [];
        }
        catch
        {
            return [];
        }
    }

    private void EnsureSchema()
    {
        var dbPath = ResolveDatabasePath();
        Directory.CreateDirectory(Path.GetDirectoryName(dbPath)!);
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS accounts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              doubao_id TEXT NOT NULL UNIQUE,
              sec_user_id TEXT,
              name TEXT,
              screen_name TEXT,
              avatar_url TEXT,
              cookies_json TEXT NOT NULL,
              cookie_count INTEGER NOT NULL DEFAULT 0,
              source_name TEXT,
              auto_kick_enabled INTEGER NOT NULL DEFAULT 1,
              status TEXT NOT NULL DEFAULT 'active',
              last_error TEXT,
              last_account_sync TEXT,
              last_device_sync TEXT,
              last_kick_at TEXT,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """;
        command.ExecuteNonQuery();
    }

    private SqliteConnection OpenConnection()
    {
        var connection = new SqliteConnection($"Data Source={ResolveDatabasePath()}");
        connection.Open();
        return connection;
    }

    private static int LastInsertRowId(SqliteConnection connection)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT last_insert_rowid()";
        return Convert.ToInt32((long)(cmd.ExecuteScalar() ?? 0L));
    }

    private static int? FindAccountIdByDoubaoId(SqliteConnection connection, string doubaoId, int? excludeId)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = excludeId.HasValue
            ? "SELECT id FROM accounts WHERE doubao_id = $doubaoId AND id != $excludeId LIMIT 1"
            : "SELECT id FROM accounts WHERE doubao_id = $doubaoId LIMIT 1";
        cmd.Parameters.AddWithValue("$doubaoId", doubaoId);
        if (excludeId.HasValue)
        {
            cmd.Parameters.AddWithValue("$excludeId", excludeId.Value);
        }

        var result = cmd.ExecuteScalar();
        return result is null ? null : Convert.ToInt32(result);
    }

    private static void UpdatePendingRow(
        SqliteConnection connection,
        int accountId,
        string cookiesJson,
        int cookieCount,
        string sourceName,
        DoubaoAccountProfile profile,
        string name)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = """
            UPDATE accounts
            SET doubao_id = $doubaoId,
                sec_user_id = $secUserId,
                name = $name,
                screen_name = $screenName,
                avatar_url = $avatarUrl,
                cookies_json = $cookiesJson,
                cookie_count = $cookieCount,
                source_name = $sourceName,
                status = 'active',
                last_error = NULL,
                last_account_sync = datetime('now'),
                updated_at = datetime('now')
            WHERE id = $id
            """;
        cmd.Parameters.AddWithValue("$doubaoId", profile.DoubaoId);
        cmd.Parameters.AddWithValue("$secUserId", profile.SecUserId);
        cmd.Parameters.AddWithValue("$name", name);
        cmd.Parameters.AddWithValue("$screenName", profile.ScreenName);
        cmd.Parameters.AddWithValue("$avatarUrl", profile.AvatarUrl);
        cmd.Parameters.AddWithValue("$cookiesJson", cookiesJson);
        cmd.Parameters.AddWithValue("$cookieCount", cookieCount);
        cmd.Parameters.AddWithValue("$sourceName", sourceName);
        cmd.Parameters.AddWithValue("$id", accountId);
        cmd.ExecuteNonQuery();
    }

    private static void UpdateAccountRow(
        SqliteConnection connection,
        int accountId,
        string cookiesJson,
        int cookieCount,
        string sourceName,
        DoubaoAccountProfile profile,
        string name,
        string status,
        string? lastError)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = """
            UPDATE accounts
            SET sec_user_id = $secUserId,
                name = $name,
                screen_name = $screenName,
                avatar_url = $avatarUrl,
                cookies_json = $cookiesJson,
                cookie_count = $cookieCount,
                source_name = $sourceName,
                status = $status,
                last_error = $lastError,
                last_account_sync = datetime('now'),
                updated_at = datetime('now')
            WHERE id = $id
            """;
        cmd.Parameters.AddWithValue("$secUserId", profile.SecUserId);
        cmd.Parameters.AddWithValue("$name", name);
        cmd.Parameters.AddWithValue("$screenName", profile.ScreenName);
        cmd.Parameters.AddWithValue("$avatarUrl", profile.AvatarUrl);
        cmd.Parameters.AddWithValue("$cookiesJson", cookiesJson);
        cmd.Parameters.AddWithValue("$cookieCount", cookieCount);
        cmd.Parameters.AddWithValue("$sourceName", sourceName);
        cmd.Parameters.AddWithValue("$status", status);
        cmd.Parameters.AddWithValue("$lastError", (object?)lastError ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$id", accountId);
        cmd.ExecuteNonQuery();
    }

    private static void DeleteAccountInternal(SqliteConnection connection, int accountId)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM accounts WHERE id = $id";
        command.Parameters.AddWithValue("$id", accountId);
        command.ExecuteNonQuery();
    }

    private static string ResolveDatabasePath()
    {
        var envDir = Environment.GetEnvironmentVariable("DOUBAO_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(envDir))
        {
            return Path.Combine(envDir, DbFileName);
        }

        var localAppData = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "豆包账号客户端",
            "data",
            DbFileName);

        var baseDir = AppContext.BaseDirectory;
        var current = new DirectoryInfo(baseDir);
        while (current is not null)
        {
            var candidate = Path.Combine(current.FullName, "data", DbFileName);
            if (File.Exists(candidate))
            {
                return candidate;
            }
            current = current.Parent;
        }

        return localAppData;
    }
}
