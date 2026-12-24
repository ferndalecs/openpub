//! Puts the OpenPub icon and version details into the Windows program file.

fn main() {
    println!("cargo:rerun-if-changed=assets/openpub.ico");
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/openpub.ico");
        res.set("ProductName", "OpenPub");
        res.set("FileDescription", "OpenPub - Publisher file viewer and editor");
        res.set("CompanyName", "OpenPub");
        // (the few boxes Windows itself shows have today's buttons, not those of Windows 95)
        res.set_manifest(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>"#,
        );
        if let Err(e) = res.compile() {
            // the program still works without its icon
            println!("cargo:warning=The icon couldn't be embedded: {e}");
        }
    }
}
