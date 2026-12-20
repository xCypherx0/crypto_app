"""Чтение и запись в PostgreSQL. Отдельная транзакция на каждую операцию."""
import os
from pathlib import Path

import pandas as pd
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .sources import COLUMNS, load_seed


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=5)


def write_rows(conn, frame):
    if frame.empty:
        return
    # В SQL подставляются только фиксированные имена колонок из COLUMNS.
    fields = ", ".join(["day", *COLUMNS])
    assignments = ", ".join(f"{c}=COALESCE(excluded.{c}, observations.{c})" for c in COLUMNS)
    with conn.cursor() as cur:
        cur.execute("CREATE TEMP TABLE incoming (LIKE observations) ON COMMIT DROP")
        with cur.copy(f"COPY incoming ({fields}) FROM STDIN") as stream:
            for day, *values in frame[COLUMNS].itertuples(name=None):
                values = [None if pd.isna(x) else x for x in values]
                if values[-1] is not None:
                    values[-1] = int(values[-1])
                stream.write_row([day.date(), *values])
        cur.execute(f"""INSERT INTO observations ({fields}) SELECT {fields} FROM incoming
                        ON CONFLICT(day) DO UPDATE SET {assignments}""")


def initialize():
    with connect() as conn:
        conn.execute(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
        if not conn.execute("SELECT EXISTS (SELECT 1 FROM observations)").fetchone()[0]:
            write_rows(conn, load_seed())
        status = conn.execute("SELECT updated_at, sources FROM sync_state").fetchone()
        rows = conn.execute("SELECT day, " + ", ".join(COLUMNS) + " FROM observations ORDER BY day").fetchall()
    frame = pd.DataFrame(rows, columns=["date", *COLUMNS]).set_index("date")
    frame.index = pd.DatetimeIndex(frame.index)
    return frame, status or (None, {})


def save_refresh(changes, statuses):
    with connect() as conn:
        write_rows(conn, changes)
        return conn.execute("""INSERT INTO sync_state(id,sources) VALUES (1,%s)
            ON CONFLICT(id) DO UPDATE SET sources=excluded.sources, updated_at=now()
            RETURNING updated_at""", (Jsonb(statuses),)).fetchone()[0]


def conversation(thread_id):
    with connect() as conn, conn.cursor(row_factory=dict_row) as cur:
        rows = cur.execute("""SELECT question, answer FROM reports
            WHERE thread_id=%s ORDER BY id DESC LIMIT 12""", (thread_id,)).fetchall()
        return rows[::-1]


def save_report(question, answer, mode, day, thread_id):
    with connect() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute("""INSERT INTO reports(question, answer, mode, as_of, thread_id)
                      VALUES (%s,%s,%s,%s,%s) RETURNING *""", (question, answer, mode, day, thread_id))
        return cur.fetchone()


def reports():
    with connect() as conn, conn.cursor(row_factory=dict_row) as cur:
        return cur.execute("SELECT * FROM reports WHERE thread_id IN (SELECT thread_id FROM reports GROUP BY thread_id ORDER BY max(id) DESC LIMIT 100) ORDER BY id DESC").fetchall()
