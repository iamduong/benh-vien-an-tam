namespace api.Lib.Setting;

public sealed class RedisSetting
{
    public string ConnectionString { get; set; } = "localhost:6379";
    public string InstanceName { get; set; } = "antam:";
}
