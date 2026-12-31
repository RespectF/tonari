# Sets the speaker volume (0-100) and prints what it really is afterwards.
param([ValidateRange(0, 100)][int]$Percent)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int GetChannelCount(out uint count);
    [PreserveSig] int SetMasterVolumeLevel(float level, IntPtr context);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, IntPtr context);
    [PreserveSig] int GetMasterVolumeLevel(out float level);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint channel, float level, IntPtr context);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, IntPtr context);
    [PreserveSig] int GetChannelVolumeLevel(uint channel, out float level);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool isMuted, IntPtr context);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    [PreserveSig] int Activate(ref Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object part);
}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator { }

public static class Speaker {
    const int NotFound = unchecked((int)0x80070490);

    // -1: this computer has no speaker.
    public static int Set(int percent) {
        IMMDevice device;
        int status = ((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out device);
        if (status == NotFound) return -1;
        Marshal.ThrowExceptionForHR(status);
        Guid id = typeof(IAudioEndpointVolume).GUID;
        object part;
        Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, IntPtr.Zero, out part));
        IAudioEndpointVolume volume = (IAudioEndpointVolume)part;
        Marshal.ThrowExceptionForHR(volume.SetMasterVolumeLevelScalar(percent / 100f, IntPtr.Zero));
        Marshal.ThrowExceptionForHR(volume.SetMute(percent == 0, IntPtr.Zero));
        float level;
        Marshal.ThrowExceptionForHR(volume.GetMasterVolumeLevelScalar(out level));
        return (int)Math.Round(level * 100);
    }
}
'@
$volume = [Speaker]::Set($Percent)
ConvertTo-Json -InputObject @{ volume = $volume } -Compress
