#!/usr/bin/env bash
# Turno do modo "agendado": posta cada horário na hora certa e salva o estado a cada post.
# Fica ligado até o último horário do dia ou até ~5h40 (o GitHub corta jobs com 6h).
set -u
FIM=$(( $(date +%s) + 340 * 60 ))

sincronizar() {
  # Traz links novos que você adicionou (produtos.txt) antes de cada tentativa.
  git pull -q --rebase --autostash origin main || { git rebase --abort 2>/dev/null; echo "⚠️  git pull falhou"; }
}

salvar() {
  git add data docs
  git diff --cached --quiet && return 0
  git commit -q -m "agente: atualiza estado [skip ci]"
  for i in 1 2 3; do
    git push -q origin HEAD:main && return 0
    git pull -q --rebase -X theirs origin main || git rebase --abort 2>/dev/null
    sleep 5
  done
  echo "⚠️  Não consegui salvar o estado no repositório"
}

atualizar_tokens() {
  [ -n "${GH_PAT:-}" ] || return 0
  if [ -f .tokens/ml-refresh-token ]; then GH_TOKEN="$GH_PAT" gh secret set ML_REFRESH_TOKEN < .tokens/ml-refresh-token && rm .tokens/ml-refresh-token && echo "ML_REFRESH_TOKEN atualizado"; fi
  if [ -f .tokens/ig-token ]; then GH_TOKEN="$GH_PAT" gh secret set IG_ACCESS_TOKEN < .tokens/ig-token && rm .tokens/ig-token && echo "IG_ACCESS_TOKEN atualizado"; fi
}

while :; do
  sincronizar
  echo "── $(TZ=America/Sao_Paulo date '+%d/%m %H:%M') (Brasília) ──"
  node src/agent.js --agendado || echo "⚠️  Tentativa falhou; tento de novo em breve"
  salvar
  atualizar_tokens

  ESPERA=$(node src/agent.js --espera | tail -1)
  case "$ESPERA" in ''|*[!0-9-]*) ESPERA=600 ;; esac
  if [ "$ESPERA" -lt 0 ]; then echo "✅ Horários de hoje encerrados"; break; fi
  if [ $(( $(date +%s) + ESPERA )) -gt "$FIM" ]; then echo "⏹️  Fim do turno; o próximo disparo continua"; break; fi
  echo "⏳ Próxima tentativa em $(( ESPERA / 60 )) min"
  sleep "$ESPERA"
done
