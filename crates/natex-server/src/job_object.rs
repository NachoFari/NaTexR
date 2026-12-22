//! Windows Job Object guard ensuring zero orphan child processes.
//!
//! Creates a Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`
//! and assigns the current process to it so that Windows automatically
//! terminates all spawned child processes (`tectonic`, `typst`, `pdflatex`,
//! `xelatex`, `lualatex`, `biber`, `cloudflared`, etc.) the instant
//! `NaTexR-v2.exe` exits or crashes.

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::ptr;
    use std::sync::OnceLock;

    use tracing::{debug, info, warn};

    #[allow(non_upper_case_globals)]
    const JobObjectExtendedLimitInformation: i32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const FALSE: i32 = 0;

    #[repr(C)]
    #[derive(Default)]
    #[allow(non_snake_case, non_camel_case_types)]
    pub(super) struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
        pub PerProcessUserTimeLimit: i64,
        pub PerJobUserTimeLimit: i64,
        pub LimitFlags: u32,
        pub MinimumWorkingSetSize: usize,
        pub MaximumWorkingSetSize: usize,
        pub ActiveProcessLimit: u32,
        pub Affinity: usize,
        pub PriorityClass: u32,
        pub SchedulingClass: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    #[allow(non_snake_case, non_camel_case_types)]
    pub(super) struct IO_COUNTERS {
        pub ReadOperationCount: u64,
        pub WriteOperationCount: u64,
        pub OtherOperationCount: u64,
        pub ReadTransferCount: u64,
        pub WriteTransferCount: u64,
        pub OtherTransferCount: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    #[allow(non_snake_case, non_camel_case_types)]
    pub(super) struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
        pub BasicLimitInformation: JOBOBJECT_BASIC_LIMIT_INFORMATION,
        pub IoInfo: IO_COUNTERS,
        pub ProcessMemoryLimit: usize,
        pub JobMemoryLimit: usize,
        pub PeakProcessMemoryUsed: usize,
        pub PeakJobMemoryUsed: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *const c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: i32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
        fn GetCurrentProcess() -> *mut c_void;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    static JOB_HANDLE: OnceLock<usize> = OnceLock::new();

    pub fn init_kill_on_close_job() {
        let _ = JOB_HANDLE.get_or_init(|| {
            // Safety: Calling Win32 kernel32 job object APIs with valid repr(C) structs
            // and properly checked/closed handles.
            unsafe {
                let job = CreateJobObjectW(ptr::null(), ptr::null());
                if job.is_null() {
                    warn!("No se pudo crear Windows Job Object (CreateJobObjectW devolvió null)");
                    return 0;
                }

                let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

                let ok = SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast::<c_void>(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if ok == 0 {
                    warn!("No se pudo configurar JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE en Job Object");
                    CloseHandle(job);
                    return 0;
                }

                let current = GetCurrentProcess();
                if AssignProcessToJobObject(job, current) == 0 {
                    warn!(
                        "No se pudo asignar el proceso actual al Job Object; se continuará usando assign_pid explícito"
                    );
                } else {
                    info!("Windows Job Object (KILL_ON_JOB_CLOSE) activo para proceso actual");
                }

                // Intentionally keep the handle open for the lifetime of the process so Windows
                // closes it only on exit/crash and kills all assigned child processes.
                job as usize
            }
        });
    }

    pub fn assign_pid(pid: u32) {
        let Some(&raw_job) = JOB_HANDLE.get() else {
            return;
        };
        if raw_job == 0 {
            return;
        }
        let job = raw_job as *mut c_void;

        // Safety: Opens the target process with minimal required rights, assigns it to the
        // live global job handle, and always closes the process handle afterwards.
        unsafe {
            let proc_handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, FALSE, pid);
            if proc_handle.is_null() {
                debug!("OpenProcess falló para PID {pid} al asignar al Job Object");
                return;
            }
            if AssignProcessToJobObject(job, proc_handle) == 0 {
                debug!(
                    "AssignProcessToJobObject devolvió 0 para PID {pid} (puede pertenecer ya al Job Object)"
                );
            }
            CloseHandle(proc_handle);
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn init_kill_on_close_job() {}
    pub fn assign_pid(_pid: u32) {}
}

/// Initializes the global Windows Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`
/// and assigns the current process to it. No-op on non-Windows platforms.
pub fn init_kill_on_close_job() {
    imp::init_kill_on_close_job();
}

/// Explicitly assigns a child process ID to the global Job Object.
/// No-op on non-Windows platforms or if the job was not initialized.
pub fn assign_pid(pid: u32) {
    imp::assign_pid(pid);
}

#[cfg(all(test, windows, target_pointer_width = "64"))]
mod tests {
    use std::mem::{offset_of, size_of};

    use super::imp::{
        IO_COUNTERS, JOBOBJECT_BASIC_LIMIT_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    };

    #[test]
    fn job_object_struct_layouts_match_windows_x64() {
        assert_eq!(size_of::<JOBOBJECT_BASIC_LIMIT_INFORMATION>(), 64);
        assert_eq!(offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, LimitFlags), 16);
        assert_eq!(
            offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, MinimumWorkingSetSize),
            24
        );
        assert_eq!(
            offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, ActiveProcessLimit),
            40
        );
        assert_eq!(offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, Affinity), 48);
        assert_eq!(
            offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, PriorityClass),
            56
        );
        assert_eq!(
            offset_of!(JOBOBJECT_BASIC_LIMIT_INFORMATION, SchedulingClass),
            60
        );

        assert_eq!(size_of::<IO_COUNTERS>(), 48);

        assert_eq!(size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>(), 144);
        assert_eq!(offset_of!(JOBOBJECT_EXTENDED_LIMIT_INFORMATION, IoInfo), 64);
        assert_eq!(
            offset_of!(JOBOBJECT_EXTENDED_LIMIT_INFORMATION, ProcessMemoryLimit),
            112
        );
        assert_eq!(
            offset_of!(JOBOBJECT_EXTENDED_LIMIT_INFORMATION, PeakJobMemoryUsed),
            136
        );
    }
}
