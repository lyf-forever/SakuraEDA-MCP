# ⚡ 编译完成后把固件复制到 firmware/<env>_firmware.<ext>，方便电小樱 firmware_analyze 读取
Import("env")
import shutil
import pathlib


def after_build(source, target, env):
    proj = pathlib.Path(env.subst("$PROJECT_DIR"))
    build = pathlib.Path(env.subst("$BUILD_DIR"))
    out = proj / "firmware"
    out.mkdir(exist_ok=True)
    for name in ("firmware.elf", "firmware.bin", "firmware.hex", "firmware.uf2"):
        src = build / name
        if src.exists():
            dst = out / (env.subst("$PIOENV") + "_" + name)
            shutil.copy2(src, dst)
            print("[sakura] copied", dst)


env.AddPostAction("$BUILD_DIR/firmware.elf", after_build)
