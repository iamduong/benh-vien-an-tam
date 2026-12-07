using api.Contract;
using api.Contract.Chatbot;
using api.Lib;
using api.Lib.Chatbot;
using api.Service;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Route("api/chatbot")]
public sealed class ChatbotController(
    Chatbot chatbot,
    ChatbotKnowledgeService knowledgeService,
    ChatbotContextService contextService) : ControllerBase
{
    [HttpPost("chat")]
    [AllowAnonymous]
    public async Task<IActionResult> Chat(
        ChatbotRequest request,
        CancellationToken cancellationToken)
    {
        var hasPrivateContext = request.AppointmentUuid.HasValue || request.PrescriptionUuid.HasValue;
        var accountUuid = User.GetAccountUuid();
        if (hasPrivateContext && !accountUuid.HasValue)
        {
            return ApiResponse<ChatbotReply>.Unauthorized(
                "Vui lòng đăng nhập để hỏi về lịch khám hoặc đơn thuốc.");
        }

        var privateContext = accountUuid.HasValue
            ? await contextService.GetPrivateContextAsync(
                accountUuid.Value,
                request.AppointmentUuid,
                request.PrescriptionUuid,
                cancellationToken)
            : null;

        if (hasPrivateContext && privateContext is null)
        {
            return ApiResponse<ChatbotReply>.NotFound(
                "Không tìm thấy dữ liệu cá nhân tương ứng.");
        }

        var knowledge = await knowledgeService.GetPublicKnowledgeAsync(cancellationToken);
        var reply = await chatbot.AskAsync(
            request,
            knowledge,
            privateContext ?? "Không có dữ liệu cá nhân được cấp cho câu hỏi này.",
            cancellationToken);

        return ApiResponse<ChatbotReply>.RequestSuccess(
            new ChatbotReply(reply),
            "Chatbot đã trả lời.");
    }
}
