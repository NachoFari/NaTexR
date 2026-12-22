//! Core domain logic, configuration, project management, templates, and ZIP I/O for NaTexR.

pub mod config;
pub mod projects;
pub mod templates;
pub mod zip_io;

pub use config::{
    find_available_port, get_local_ip, load_config, save_config, AppConfig, AppPaths, EngineKind,
    LatexCompiler, ProjectMeta, RuntimeState, APP_VERSION, GITHUB_REPO,
};
pub use projects::{
    check_update, create_file_or_folder, create_project, delete_asset, delete_file,
    get_snapshot_content, list_gallery_images, list_projects, list_projects_details,
    list_snapshots, load_project, move_file, rename_asset, rename_file,
    resolve_safe_project_path, save_file, save_snapshot, upload_base64, BibEntry, CoreError,
    FileNode, GalleryImage, LoadedProject, ProjectDetails, SnapshotFull, SnapshotMeta,
    UpdateCheckResult,
};
pub use templates::{
    apply_template, list_templates, save_user_template, ApplyTemplateResult, TemplateInfo,
    TemplateList,
};
pub use zip_io::{export_project_zip, import_project_zip, ImportZipResult};
