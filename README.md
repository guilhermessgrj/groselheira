# Groselheira

Soundboard que roda no seu PC e abre para quem estiver na mesma rede. Não tem dependências além do Node.js.

## O que faz

- Envio de áudio por arquivo (MP3, WAV, OGG, M4A ou WebM, até 10 MB) ou gravação na hora, pelo celular ou computador
- Onda de áudio com progresso, curtidas, reações e favoritos
- Aba para tocar os sons pelos pads e teclas de um Akai MPK Mini MK3 (Chrome ou Edge)
- Modo claro e escuro

## Como rodar

Precisa do [Node.js](https://nodejs.org) e do OpenSSL (no Windows, já vem com o Git).

```
node server.js
```

No Windows, também dá para abrir `iniciar.bat`. Neste PC, acesse `http://localhost:3000`. O endereço para os outros aparelhos da rede aparece no terminal.

O certificado HTTPS é gerado no primeiro início. Como é autoassinado, o navegador mostra um aviso na primeira visita. Sem OpenSSL o site funciona só em HTTP, e a gravação e o MIDI ficam disponíveis apenas em `localhost`.

| Arquivo | Para que serve |
|---|---|
| `iniciar.bat` | Inicia com janela |
| `iniciar-oculto.vbs` | Inicia sem janela, útil para uma tarefa agendada no logon |
| `parar-servidor.bat` | Para o servidor da porta 3000 |

## Configuração

Variáveis de ambiente:

- `PORT`: porta do servidor (padrão `3000`)
- `ALLOW_REMOTE_DELETE=1`: permite que outros aparelhos apaguem sons. Por padrão, só o próprio PC pode.

Não há login: qualquer pessoa na rede pode ouvir e enviar sons. Use em uma rede de confiança e não exponha a porta na internet.

## Dados

Os áudios ficam em `sounds/` e os dados em `sounds.json`. Os dois, e a pasta `certs/`, ficam fora do Git, então o repositório começa sem nenhum som.

As teclas do MPK são preenchidas pelo nome do som: Bumbo, Caixa, Chimbal, Prato, Ba dum tss, Latido, Trem, Faah, Buzina, Boing, Trombone triste, Peido e Plim.
