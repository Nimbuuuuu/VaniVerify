use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jint, jlong, jstring, JNI_TRUE};
use jni::JNIEnv;
use vani_batch_manager::{PortalSnapshot, RecordInfo};
use vani_portal_adapters::{click_fast_yes_js, swecha_portal_scripts};
use vani_rust_engine::VaniEngine;
use vani_session_manager::{SessionCheckpoint, SessionConfig};

fn get_str(env: &mut JNIEnv, s: &JString) -> String {
    env.get_string(s).map(|v| v.into()).unwrap_or_default()
}

fn new_jstring(env: &mut JNIEnv, s: &str) -> jstring {
    env.new_string(s).map(|j| j.into_raw()).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeVersion(
    env: JNIEnv,
    _cls: JClass,
) -> jstring {
    env.new_string("3.1.0").map(|j| j.into_raw()).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeCreateEngine(
    mut env: JNIEnv,
    _cls: JClass,
    config_json: JString,
    now_ms: jlong,
) -> jlong {
    let raw = get_str(&mut env, &config_json);
    let cfg: SessionConfig = serde_json::from_str(&raw).unwrap_or_default();
    let engine = Box::new(VaniEngine::new(cfg, now_ms.max(0) as u64));
    Box::into_raw(engine) as jlong
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeDestroyEngine(
    _env: JNIEnv,
    _cls: JClass,
    handle: jlong,
) {
    if handle != 0 {
        unsafe { drop(Box::from_raw(handle as *mut VaniEngine)) };
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeStart(
    _env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    now_ms: jlong,
) {
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_mut() } {
        eng.start(now_ms.max(0) as u64);
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativePause(
    _env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    now_ms: jlong,
) {
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_mut() } {
        eng.pause(now_ms.max(0) as u64);
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeResume(
    _env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    now_ms: jlong,
) {
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_mut() } {
        eng.resume(now_ms.max(0) as u64);
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeStop(
    _env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    now_ms: jlong,
) {
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_mut() } {
        eng.stop(now_ms.max(0) as u64);
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeStep(
    mut env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    snapshot_json: JString,
    now_ms: jlong,
) -> jstring {
    let raw = get_str(&mut env, &snapshot_json);
    let snap: PortalSnapshot = serde_json::from_str(&raw).unwrap_or_default();
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_mut() } {
        let tick = eng.step(&snap, now_ms.max(0) as u64);
        let out = serde_json::to_string(&tick).unwrap_or_else(|_| "{}".into());
        return new_jstring(&mut env, &out);
    }
    new_jstring(&mut env, "{}")
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeRecordClickResult(
    mut env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    record_json: JString,
    pending: jboolean,
    ok: jboolean,
    error_str: JString,
    now_ms: jlong,
) {
    let raw = get_str(&mut env, &record_json);
    let err = get_str(&mut env, &error_str);
    if let (Some(eng), Ok(rec)) = (
        unsafe { (handle as *mut VaniEngine).as_mut() },
        serde_json::from_str::<RecordInfo>(&raw),
    ) {
        let ts = now_ms.max(0) as u64;
        if pending == JNI_TRUE {
            eng.note_yes_dispatched(&rec, ts);
        } else if ok == JNI_TRUE {
            eng.note_yes_confirmed(&rec, ts);
        } else {
            eng.note_action_failed(&rec, &err, ts);
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeExportCheckpoint(
    mut env: JNIEnv,
    _cls: JClass,
    handle: jlong,
) -> jstring {
    if let Some(eng) = unsafe { (handle as *mut VaniEngine).as_ref() } {
        let cp = eng.export_checkpoint();
        let json = serde_json::to_string(&cp).unwrap_or_else(|_| "{}".into());
        return new_jstring(&mut env, &json);
    }
    new_jstring(&mut env, "{}")
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeRestoreCheckpoint(
    mut env: JNIEnv,
    _cls: JClass,
    handle: jlong,
    checkpoint_json: JString,
) -> jboolean {
    let raw = get_str(&mut env, &checkpoint_json);
    if let (Some(eng), Ok(cp)) = (
        unsafe { (handle as *mut VaniEngine).as_mut() },
        serde_json::from_str::<SessionCheckpoint>(&raw),
    ) {
        eng.restore_checkpoint(cp);
        return JNI_TRUE;
    }
    0
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeGetPortalScriptsJson(
    mut env: JNIEnv,
    _cls: JClass,
) -> jstring {
    let s = serde_json::to_string(&swecha_portal_scripts()).unwrap_or_else(|_| "{}".into());
    new_jstring(&mut env, &s)
}

#[no_mangle]
pub extern "system" fn Java_com_vaniverify_core_RustEngineBridge_nativeClickFastYesJs(
    mut env: JNIEnv,
    _cls: JClass,
    idx: jint,
) -> jstring {
    let js = click_fast_yes_js(idx.max(0) as u32);
    new_jstring(&mut env, &js)
}
