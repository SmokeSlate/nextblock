use tauri::{Url, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const NEXT_BLOCK_ORIGIN: &str = "https://nextblock.fyi";

fn browser_destination(navigation: &Url) -> Option<Url> {
    let origin = Url::parse(NEXT_BLOCK_ORIGIN).ok()?;
    if navigation.origin() != origin.origin() || navigation.path() != "/auth/external" {
        return None;
    }
    let (_, next) = navigation.query_pairs().find(|(key, _)| key == "next")?;
    if !next.starts_with('/') {
        return None;
    }
    let destination = origin.join(&next).ok()?;
    if destination.origin() != origin.origin()
        || !destination.username().is_empty()
        || destination.password().is_some()
    {
        return None;
    }
    if next == "/#settings" || destination.path() == "/oauth/native/connect" {
        return Some(destination);
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .user_agent("WickCentralTauri")
                .on_navigation(move |url| {
                    if let Some(destination) = browser_destination(url) {
                        if let Err(error) =
                            handle.opener().open_url(destination.as_str(), None::<&str>)
                        {
                            eprintln!("Could not open Next Block in the system browser: {error}");
                        }
                        return false;
                    }
                    true
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Next Block could not start");
}
