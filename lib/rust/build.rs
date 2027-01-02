// Compiles lib/core/codec.c, the same file the viewer and the Node.js tools use, for this machine. The WebAssembly module keeps its working
// state in global variables, one module per thread. Here all threads share one copy of the code, so these variables become thread-local.
use std::{env, fs, path::PathBuf};

const STATE: [&str; 3] = [
    "static u64 bb; static int bn; static u8 *bp;",
    "static int *CS, *CI; static Pt *CP; static int GS, GB, KN;",
    "static u8 PBITS[64], CBITS[64]; static int ready;",
];
const NAMES: [&str; 22] = [
    "init", "sortKey", "tokA", "mergeKeys", "tokB", "cumulate", "encode", "tables", "tokStyle", "tokPath", "orderTile", "thinTile", "fillPt", "decA", "decB", "decStyle", "decPath", "tokScan", "decScan", "tokLow", "decLow", "fillColor",
];

fn main() {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    // SRP_CODEC: another codec.c, to compare with a branch that is not merged yet
    println!("cargo:rerun-if-env-changed=SRP_CODEC");
    println!("cargo:rerun-if-env-changed=SRP_PLAIN");
    let path = env::var("SRP_CODEC").map(PathBuf::from).unwrap_or(root.join("../core/codec.c"));
    println!("cargo:rerun-if-changed={}", path.display());
    println!("cargo:rerun-if-changed=native/wasm_simd128.h");
    let mut code = fs::read_to_string(&path).expect("codec.c");
    // the tables behind `ready` are the same for everybody and are filled once, before any thread starts (Codec::init)
    for s in &STATE[..2] {
        assert!(code.contains(s), "codec.c has changed: \"{s}\" is not there any more. Look at the global variables and correct build.rs");
        code = code.replace(s, &s.replace("static ", "static _Thread_local "));
    }
    assert!(code.contains(STATE[2]), "codec.c has changed: the tables are declared in another way");
    let globals = code.lines().filter_map(|l| l.split_once(';')).filter(|(l, _)| l.starts_with("static ") && !l.contains('(') && !l.contains("const ")).count();
    assert!(globals == 3, "codec.c has {globals} lines of global variables instead of 3: decide which of them must be thread-local");
    let mut head = String::from("#define export_name(x) used\n");
    for n in NAMES {
        head += &format!("#define {n} srp_{n}\n");
    }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("codec_native.c");
    fs::write(&out, head + &code).unwrap();
    let mut b = cc::Build::new();
    // no fused multiply-add: the predictions must be the same on every machine
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    if arch == "wasm32" {
        b.flag("-msimd128").flag("-mbulk-memory"); // the compiler's own wasm_simd128.h
    } else {
        b.include(root.join("native"));
    }
    b.file(&out).opt_level(3).flag("-ffp-contract=off").flag("-fno-strict-aliasing").warnings(false);
    if env::var("SRP_PLAIN").is_ok() {
        b.define("SRP_PLAIN", None);
    } else if arch == "x86_64" {
        b.flag("-msse4.1");
    }
    b.compile("srpcodec");
}
