namespace api.Lib.Setting;

public sealed class InsuranceBenefitSettings
{
    public Dictionary<string, InsuranceBenefitLevel> Levels { get; set; } = [];
}

public sealed class InsuranceBenefitLevel
{
    public decimal CoverageRate { get; set; }
    public bool HasCoverageLimit { get; set; }
    public bool CoversOutsideScope { get; set; }
    public bool CoversTransport { get; set; }
}
