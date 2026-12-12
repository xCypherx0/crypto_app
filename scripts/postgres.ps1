# Private PostgreSQL cluster for the local demo. Existing services are untouched.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$base = Join-Path (Get-Location) '.local'
$pg = Join-Path $base 'pg'
New-Item -ItemType Directory -Force $base | Out-Null
if (!(Test-Path "$pg/PG_VERSION")) {
    if (Test-Path '.env') { throw 'Existing .env detected. Configure DATABASE_URL manually.' }
    $password = [guid]::NewGuid().ToString('N')
    $pwfile = Join-Path $base 'bootstrap.txt'
    try {
        Set-Content -Encoding ascii $pwfile $password
        & initdb -D $pg -U macro --auth=scram-sha-256 --pwfile=$pwfile --encoding=UTF8 --locale=C
        if ($LASTEXITCODE) {throw 'initdb failed'}
        Set-Content -Encoding ascii .env "DATABASE_URL=postgresql://macro:$password@127.0.0.1:55433/macrobtc"
    } finally {Remove-Item -LiteralPath $pwfile -ErrorAction SilentlyContinue}
}
& pg_ctl status -D $pg | Out-Null
if ($LASTEXITCODE) {
    & pg_ctl start -D $pg -l "$base/server.log" -o "-h 127.0.0.1 -p 55433" -w
    if ($LASTEXITCODE) {throw 'PostgreSQL start failed'}
}
if (!(Test-Path "$base/created")) {
    $old = $env:PGPASSWORD
    try {
        $url = [uri]((Get-Content .env | Where-Object {$_ -like 'DATABASE_URL=*'}) -replace '^DATABASE_URL=','')
        $env:PGPASSWORD = $url.UserInfo.Split(':')[1]
        & createdb -w -U macro -h 127.0.0.1 -p 55433 macrobtc
        if ($LASTEXITCODE) {throw 'createdb failed'}
        New-Item -ItemType File "$base/created" | Out-Null
    } finally {$env:PGPASSWORD = $old}
}
