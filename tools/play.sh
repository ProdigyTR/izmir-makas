# tools/play.sh ad [node adımları...]: oyunu açar, yola çıkar, adımları uygular
n=$1; shift; t0=$(date +%s)
timeout ${TMO:-66} node tools/shot.mjs "http://127.0.0.1:${PORT:-8090}/?test" - --size=${SIZE:-1280x720} --timeout=42000 --max=${MAX:-62000} --wait="window.READY" --eval="G.ui.pick('${CAR:-golf}');document.getElementById('play').click();1" --sleep=${W0:-3500} "$@" 2>&1 | grep --line-buffered -v favicon | cut -c1-900
echo "süre $(( $(date +%s)-t0 )) sn"
