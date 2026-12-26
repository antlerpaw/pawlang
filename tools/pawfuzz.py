#!/usr/bin/env python3
# Original PawLang fuzzer: random programs, compile+run with
# timeout, classify exit codes. Developed by Antler & Paw Labs.
import random, subprocess, sys, tempfile, os
seed=int(sys.argv[1]) if len(sys.argv)>1 else 67
n=int(sys.argv[2]) if len(sys.argv)>2 else 50
rng=random.Random(seed)
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def prog(i):
    a=rng.randint(-100,100); b=rng.randint(1,20)
    ops=["+","-","*","%"]
    return f'fn main() -> int {{ let x: int = {a}; let y: int = {b}; print(int_to_str(x {rng.choice(ops)} y)); let s: string = "paw"; print(substr(s, 0, {rng.randint(0,5)})); return 0; }}'
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["cc","-O2","-o",tmp+"/pawc-bootstrap",root+"/bootstrap/pawc.c"],check=True)
    subprocess.run([tmp+"/pawc-bootstrap",root+"/compiler/pawc.paw","-o",tmp+"/pawc.s"],check=True)
    subprocess.run(["cc","-O2","-o",tmp+"/pawc",tmp+"/pawc.s",root+"/runtime/runtime.c"],check=True)
    ok=panic=crash=0
    for i in range(n):
        open(tmp+"/f.paw","w").write(prog(i))
        r=subprocess.run([tmp+"/pawc",tmp+"/f.paw","-o",tmp+"/f.s"],capture_output=True,timeout=10)
        if r.returncode!=0: panic+=1; continue
        subprocess.run(["cc","-O1","-fsanitize=address,undefined","-o",tmp+"/f",tmp+"/f.s",root+"/runtime/runtime.c"],check=True,capture_output=True)
        r=subprocess.run([tmp+"/f"],capture_output=True,timeout=5,env={**os.environ,"ASAN_OPTIONS":"detect_leaks=0"})
        if r.returncode==0: ok+=1
        elif r.returncode==1: panic+=1
        else: crash+=1; print("CRASH",i,r.returncode,r.stderr[:200])
    print(f"pawfuzz: seed={seed} n={n} ok={ok} panic={panic} crash={crash}")
    sys.exit(1 if crash else 0)
