using System.ComponentModel.DataAnnotations;

namespace api.Contract.Chatbot;

public sealed class ChatbotRequest
{
    [Required]
    [StringLength(2000, MinimumLength = 1)]
    public string Message { get; init; } = string.Empty;

    public ChatbotMessage[] History { get; init; } = [];
    public Guid? AppointmentUuid { get; init; }
    public Guid? PrescriptionUuid { get; init; }
}

public sealed class ChatbotMessage
{
    [Required]
    public string Role { get; init; } = string.Empty;

    [Required]
    [StringLength(4000)]
    public string Content { get; init; } = string.Empty;
}

public sealed record ChatbotReply(string Reply);
