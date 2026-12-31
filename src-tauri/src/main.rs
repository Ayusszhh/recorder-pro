// Recorder Pro - desktop entry point (Android uses the mobile entry point in lib.rs).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    recpro_lib::run()
}
