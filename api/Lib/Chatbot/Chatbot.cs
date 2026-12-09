using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using api.Contract.Chatbot;
using api.Lib.Setting;
using Microsoft.Extensions.Options;

namespace api.Lib.Chatbot;

public sealed class Chatbot(
    HttpClient httpClient,
    IOptions<ChatbotSetting> options,
    IWebHostEnvironment environment)
{
    private readonly ChatbotSetting _setting = options.Value;

    public async Task<string> AskAsync(
        ChatbotRequest request,
        string knowledge,
        string privateContext,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_setting.Api))
        {
            return "Chatbot hiện chưa được kết nối. Bạn có thể hỏi về lịch khám, đơn thuốc, chuyên khoa, bệnh viện hoặc dịch vụ của Bệnh viện An Tâm.";
        }

        if (string.IsNullOrWhiteSpace(_setting.Model))
        {
            throw new InvalidOperationException("Thiếu cấu hình Chatbot:Model.");
        }

        var rules = await LoadRulesAsync(cancellationToken);
        var messages = new List<object>
        {
            new
            {
                role = "system",
                content = $"""
                           {rules}

                           KNOWLEDGE:
                           {knowledge}

                           PRIVATE_CONTEXT:
                           {privateContext}
                           """
            }
        };

        messages.AddRange(request.History
            .Where(item => item.Role is "user" or "assistant")
            .TakeLast(20)
            .Select(item => new { role = item.Role, content = item.Content.Trim() })
            .Where(item => item.content.Length > 0)
            .Cast<object>());
        messages.Add(new { role = "user", content = request.Message.Trim() });

        var endpoint = _setting.Api.TrimEnd('/');
        if (endpoint.EndsWith("/v1", StringComparison.OrdinalIgnoreCase))
        {
            endpoint += "/chat/completions";
        }

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = JsonContent.Create(new
            {
                model = _setting.Model,
                messages,
                temperature = 0.2,
                max_tokens = 1000,
                stream = false
            })
        };

        if (!string.IsNullOrWhiteSpace(_setting.SecretKey))
        {
            httpRequest.Headers.Authorization =
                new AuthenticationHeaderValue("Bearer", _setting.SecretKey);
        }

        using var response = await httpClient.SendAsync(httpRequest, cancellationToken);
        var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
        response.EnsureSuccessStatusCode();

        var reply = ExtractReply(responseBody);
        if (string.IsNullOrWhiteSpace(reply))
        {
            throw new InvalidOperationException("Chatbot API không trả về nội dung phản hồi.");
        }

        return reply.Trim();
    }

    private async Task<string> LoadRulesAsync(CancellationToken cancellationToken)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Lib", "Chatbot", "RULE.md");
        if (!File.Exists(path))
        {
            path = Path.Combine(environment.ContentRootPath, "Lib", "Chatbot", "RULE.md");
        }

        return File.Exists(path)
            ? await File.ReadAllTextAsync(path, cancellationToken)
            : "Chỉ trả lời về Bệnh viện An Tâm và không bịa đặt dữ liệu.";
    }

    private static string? ExtractReply(string responseBody)
    {
        try
        {
            using var document = JsonDocument.Parse(responseBody);
            return ExtractReply(document.RootElement);
        }
        catch (JsonException)
        {
            var chunks = responseBody
                .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(line => line.Trim())
                .Where(line => line.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                .Select(line => line[5..].Trim())
                .Where(line => line is not "[DONE]" and not "")
                .Select(ParseStreamChunk)
                .Where(chunk => !string.IsNullOrWhiteSpace(chunk));

            var streamedReply = string.Concat(chunks);
            return string.IsNullOrWhiteSpace(streamedReply) ? null : streamedReply;
        }
    }

    private static string? ParseStreamChunk(string chunk)
    {
        try
        {
            using var document = JsonDocument.Parse(chunk);
            return ExtractReply(document.RootElement);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? ExtractReply(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (root.TryGetProperty("reply", out var reply) &&
            reply.ValueKind == JsonValueKind.String)
        {
            return reply.GetString();
        }

        if (root.TryGetProperty("answer", out var answer) &&
            answer.ValueKind == JsonValueKind.String)
        {
            return answer.GetString();
        }

        if (root.TryGetProperty("choices", out var choices) &&
            choices.ValueKind == JsonValueKind.Array &&
            choices.GetArrayLength() > 0)
        {
            var first = choices[0];
            if (first.TryGetProperty("message", out var message) &&
                message.TryGetProperty("content", out var content))
            {
                return content.GetString();
            }

            if (first.TryGetProperty("delta", out var delta) &&
                delta.TryGetProperty("content", out var deltaContent))
            {
                return deltaContent.GetString();
            }
        }

        return null;
    }
}
