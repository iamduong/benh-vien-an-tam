using api.Contract;
using api.Lib;
using CloudinaryDotNet;
using CloudinaryDotNet.Actions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace api.Controller;

[ApiController]
[Authorize]
[Route("/api/upload")]
public sealed class UploadController(Cloud cloud) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> UploadAsync([FromForm] IFormFile file)
    {
        if (file.Length == 0 || !file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Vui lòng chọn tệp hình ảnh hợp lệ." });

        await using var stream = file.OpenReadStream();

        var uploadParams = new ImageUploadParams()
        {
            File = new FileDescription(file.Name, stream)
        };

        var uploadResult = cloud.cloudinary.Upload(uploadParams);

        if (uploadResult.Error != null)
        {
            throw new AppException(message: "Upload failed");
        }

        return ApiResponse<UploadResult>.RequestSuccess(uploadResult);
    }
}
