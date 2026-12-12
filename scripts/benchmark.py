"""Небольшой воспроизводимый замер локального API при уже загруженном срезе."""
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from statistics import median

import httpx


def measure(_):
    start = perf_counter()
    result = client.get("/api/overview")
    result.raise_for_status()
    duration = (perf_counter() - start) * 1000
    assert len(result.json()["signals"]) == 8
    return duration


if __name__ == "__main__":
    with httpx.Client(base_url="http://127.0.0.1:8000", trust_env=False) as client:
        measure(0)
        with ThreadPoolExecutor(max_workers=4) as pool:
            durations = sorted(pool.map(measure, range(100)))
        print(f"n={len(durations)}, median={median(durations):.1f} ms, p95={durations[94]:.1f} ms")
