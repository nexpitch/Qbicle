#!/usr/bin/env bash
# Maakt op een Mac de tabellen die de Qbicle Connector in testmodus leest (Docker Desktop ziet het netwerk van de Mac niet).
#
#   bash scripts/mac-tabellen.sh <map> [--ping]
#
# Schrijft in <map>: arp.txt (ARP-tabel), bonjour.txt (Bonjour-aankondigingen) en netwerk.env (gateway en subnet).
# Met --ping wordt eerst elk adres in het eigen /24-netwerk één keer gepingd (alleen met scanopdracht van de eigenaar).
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging en wat je kunt doen.
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; if [[ ${BASH_SUBSHELL:-0} -eq 0 ]]; then { echo; echo "Er ging iets mis (stap op regel $LINENO, foutcode $code). Er is geen overzicht gemaakt."; echo "Stuur een schermafbeelding van dit venster naar Qbicle, dan zoeken we het uit."; } >&2; fi; exit $code' ERR
map="${1:?Geef een map op}"
mkdir -p "$map"

iface="$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')"
gateway="$(route -n get default 2>/dev/null | awk '/gateway:/{print $2}')"
myip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
if [[ -z "$gateway" || -z "$myip" ]]; then
  echo "Ik vind geen netwerkverbinding. Zit je Mac op je wifi of netwerkkabel?"
  exit 1
fi
if ! [[ "$gateway" =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.) ]]; then
  echo "Je gateway ($gateway) is geen adres in een eigen netwerk. Zit je op een VPN? Zet die uit en probeer opnieuw."
  exit 1
fi
prefix="${myip%.*}"
printf 'QBICLE_GATEWAY=%s\nQBICLE_SUBNET=%s.0/24\n' "$gateway" "$prefix" > "$map/netwerk.env"
echo "Je Mac: $myip  ·  modem/router (gateway): $gateway  ·  netwerk: $prefix.0/24"

if [[ "${2:-}" == "--ping" ]]; then
  echo "Bezig met pingen (ongeveer 10 seconden)..."
  for i in $(seq 1 254); do
    ping -c 1 -t 1 "$prefix.$i" >/dev/null 2>&1 &
    if (( i % 32 == 0 )); then wait; fi
  done
  wait
fi

echo "ARP-tabel van je Mac opslaan..."
arp -a > "$map/arp.txt"

echo "Bonjour-aankondigingen verzamelen (ongeveer 15 seconden)..."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Elke dns-sd-vraag loopt tot hij gestopt wordt; daarom na een paar seconden stoppen.
listen() { local secs="$1" out="$2"; shift 2; "$@" > "$out" 2>/dev/null & local pid=$!; sleep "$secs"; kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; return 0; }
listen 4 "$tmp/types" dns-sd -B _services._dns-sd._udp local.
n=0
for t in $(awk '$2=="Add" && NF>=7 { split($6, a, "."); print $7 "." a[1] }' "$tmp/types" | grep -E '^_[A-Za-z0-9-]+\._(tcp|udp)$' | sort -u | head -40); do
  n=$((n+1)); echo "$t" > "$tmp/bt.$n"
  listen 3 "$tmp/b.$n" dns-sd -B "$t" local. &
done
wait
: > "$tmp/lookups"
for f in "$tmp"/b.*; do
  [[ -e "$f" ]] || continue
  t="$(cat "$tmp/bt.${f##*.}")"
  awk -v t="$t" '$2=="Add" && NF>=7 { s=$7; for (k=8; k<=NF; k++) s=s" "$k; print t "\t" s }' "$f" >> "$tmp/lookups"
done
n=0
while IFS=$'\t' read -r t name; do
  n=$((n+1)); [[ $n -gt 150 ]] && break
  printf '%s %s\n' "$t" "$name" > "$tmp/lt.$n"
  listen 3 "$tmp/l.$n" dns-sd -L "$name" "$t" local. &
done < <(sort -u "$tmp/lookups")
wait
n=0
for h in $(cat "$tmp"/l.* 2>/dev/null | sed -n 's/.*can be reached at \([^ :]*\):.*/\1/p' | sed 's/\.$//' | sort -u | head -150); do
  n=$((n+1)); echo "$h" > "$tmp/gh.$n"
  listen 2 "$tmp/g.$n" dns-sd -G v4 "$h" &
done
wait
: > "$map/bonjour.txt"
for f in "$tmp"/l.*; do [[ -e "$f" ]] || continue; echo "### L $(cat "$tmp/lt.${f##*.}")"; cat "$f"; done >> "$map/bonjour.txt"
for f in "$tmp"/g.*; do [[ -e "$f" ]] || continue; echo "### G $(cat "$tmp/gh.${f##*.}")"; cat "$f"; done >> "$map/bonjour.txt"
echo "  $(grep -c 'can be reached at' "$map/bonjour.txt" || true) aankondigingen gevonden."

