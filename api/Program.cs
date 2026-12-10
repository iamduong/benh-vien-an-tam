
using System.Text;
using System.Text.Json.Serialization;
using api.Lib;
using api.Lib.Chatbot;
using api.Lib.Setting;
using api.Middleware;
using api.Service;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// CORS
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        var frontendUrl = builder.Configuration["FrontendUrl"] ?? "http://localhost:3000";
        policy.WithOrigins(frontendUrl, "http://localhost:3001")
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

// Controllers and JSON
builder.Services
    .AddControllers()
    .AddJsonOptions(options =>
        options.JsonSerializerOptions.Converters.Add(
            new JsonStringEnumConverter()));

// Swagger and OpenAPI
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddOpenApi();
// builder.Services.AddSwaggerGen(options =>
// {
//     options.CustomSchemaIds(type =>
//         type.FullName?.Replace("+", ".") ?? type.Name);
// });

// Payment configuration
builder.Services.Configure<SepaySetting>(builder.Configuration.GetSection("Sepay"));
// JWT configuration
builder.Services.Configure<JwtSetting>(builder.Configuration.GetSection("Jwt"));
// Cloud configuration
builder.Services.Configure<CloudSetting>(builder.Configuration.GetSection("Cloud"));
builder.Services.Configure<SmtpSetting>(builder.Configuration.GetSection("SMTP"));
builder.Services.Configure<RedisSetting>(builder.Configuration.GetSection("Redis"));
builder.Services.Configure<ChatbotSetting>(builder.Configuration.GetSection("Chatbot"));
builder.Services.Configure<InsuranceBenefitSettings>(builder.Configuration.GetSection("InsuranceBenefits"));

var redisSetting = builder.Configuration.GetSection("Redis").Get<RedisSetting>()
    ?? new RedisSetting();
builder.Services.AddStackExchangeRedisCache(options =>
{
    options.Configuration = redisSetting.ConnectionString;
    options.InstanceName = redisSetting.InstanceName;
});

// Common services
builder.Services.AddSingleton<SystemTelemetryService>();
builder.Services.AddScoped<PasswordHasher>();
builder.Services.AddScoped<Jwt>();
builder.Services.AddScoped<Sepay>();
builder.Services.AddScoped<Cloud>();
builder.Services.AddScoped<SMTP>();
builder.Services.AddScoped<Insurance>();
builder.Services.AddHttpClient<Chatbot>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(30);
});

// Application services
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<HospitalService>();
builder.Services.AddScoped<DepartmentService>();
builder.Services.AddScoped<MedicineService>();
builder.Services.AddScoped<AccountService>();
builder.Services.AddScoped<TimeWorkingService>();
builder.Services.AddScoped<PermissionService>();
builder.Services.AddScoped<RoleService>();
builder.Services.AddScoped<PatientService>();

builder.Services.AddScoped<AvailableMedicineService>();
builder.Services.AddScoped<DoctorProfileService>();
builder.Services.AddScoped<PrescriptionService>();
builder.Services.AddScoped<PatientPrescriptionService>();
builder.Services.AddScoped<DoctorAppointmentService>();
builder.Services.AddScoped<DoctorDashboardService>();
builder.Services.AddScoped<ClinicalExaminationService>();
builder.Services.AddScoped<PrescriptionManagementService>();

builder.Services.AddScoped<PublicService>();
builder.Services.AddScoped<AppointmentService>();
builder.Services.AddScoped<DoctorService>();
builder.Services.AddScoped<DoctorSchedulesService>();
builder.Services.AddScoped<HospitalAppointmentsService>();
builder.Services.AddScoped<ReceptionService>();
builder.Services.AddScoped<HospitalManagementService>();
builder.Services.AddScoped<HospitalStaffService>();
builder.Services.AddScoped<HospitalWorkingsService>();
builder.Services.AddScoped<MedicalServiceService>();
builder.Services.AddScoped<ReviewsService>();
builder.Services.AddScoped<SidebarService>();
builder.Services.AddScoped<SystemOverviewService>();
builder.Services.AddScoped<BranchOperationsService>();
builder.Services.AddScoped<WarehouseService>();
builder.Services.AddScoped<ChatbotKnowledgeService>();
builder.Services.AddScoped<ChatbotContextService>();
builder.Services.AddScoped<HospitalPaymentService>();
builder.Services.AddScoped<PaymentService>();
builder.Services.AddScoped<SystemReportService>();

// PostgreSQL
builder.Services.AddDbContext<DBContext>(options =>
    options.UseNpgsql(
        builder.Configuration.GetConnectionString("DefaultConnection")));

var jwtConfig = builder.Configuration.GetSection("Jwt").Get<JwtSetting>()
    ?? throw new InvalidOperationException("Thiếu cấu hình Jwt.");

if (string.IsNullOrWhiteSpace(jwtConfig.SecretKey))
{
    throw new InvalidOperationException("Jwt:SecretKey không được để trống.");
}

builder.Services
    .AddAuthentication(options =>
    {
        options.DefaultAuthenticateScheme =
            JwtBearerDefaults.AuthenticationScheme;

        options.DefaultChallengeScheme =
            JwtBearerDefaults.AuthenticationScheme;

        options.DefaultForbidScheme =
            JwtBearerDefaults.AuthenticationScheme;
    })
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;

        options.SaveToken = false;

        options.TokenValidationParameters =
            new TokenValidationParameters
            {
                ValidateIssuerSigningKey = true,

                IssuerSigningKey = new SymmetricSecurityKey(
                    Encoding.UTF8.GetBytes(jwtConfig.SecretKey)),

                ValidateIssuer = false,
                ValidateAudience = false,

                ValidateLifetime = true,
                RequireExpirationTime = true,
                ClockSkew = TimeSpan.Zero,

                NameClaimType = "uuid",
                RoleClaimType = "role"
            };

        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                context.Token = context.Request.Cookies["access_token"];
                return Task.CompletedTask;
            },

            OnTokenValidated = context =>
            {
                var tokenType = context.Principal?
                    .FindFirst("token_type")?
                    .Value;

                if (tokenType != "access")
                {
                    context.Fail(
                        "Token không phải access token.");
                }

                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();

var app = builder.Build();
app.UseMiddleware<ExceptionHandler>();

// API documentation
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();

app.UseCors("AllowFrontend");

app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<SystemTelemetryMiddleware>();

app.MapControllers();

app.Run();
