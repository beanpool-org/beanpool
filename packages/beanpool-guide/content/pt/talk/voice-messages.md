---
slug: voice-messages
title: Mensagens de voz
summary: Grave uma mensagem em vez de digitar, em uma conversa com uma pessoa ou na conversa protegida de um grupo. Onde enviar, como ouvir, por quanto tempo o servidor guarda e o que continua privado.
related: messages, groups, reporting, notifications, privacy, forum
help: Segure o microfone para gravar e solte para enviar. Deslize para a esquerda para cancelar, para cima para travar. Até 3 minutos. O servidor guarda por 30 dias.
source-hash: 139aa9fa42c86463
---

## Onde enviar

- **Em uma conversa com uma pessoa**, depois que ela vira uma conversa comum: não enquanto sua primeira mensagem ainda é uma solicitação de mensagem.
- **Na conversa de um grupo**, onde ela é protegida de ponta a ponta.
- No celular, e no app web em qualquer navegador que permita ao site usar um microfone (Chrome, Edge, Safari, Firefox, Brave).

Não dá para enviar mensagens de voz em conversas de eventos ou de empreendimentos (o servidor da comunidade pode lê-las), em uma solicitação de mensagem, no fórum, nem em uma conversa com alguém de outra comunidade. O microfone só aparece onde o servidor da sua comunidade aceita mensagens de voz: um servidor mais antigo não aceita, e então não há microfone. Se isso mudar enquanto você grava, a gravação é guardada e a caixa diz "Esta comunidade ainda não aceita mensagens de voz. Nada foi enviado."

Uma mensagem de voz que alguém envia a você em uma solicitação de mensagem aparece como "🎤 Mensagem de voz: aparece quando você aceitar". Ela não é baixada até você aceitar.

## Gravar no celular

Quando a caixa está vazia, o botão de enviar é um microfone.

- **Segure para gravar e solte para enviar.** O microfone fica vermelho e um relógio corre enquanto você grava.
- **Deslize para a esquerda para cancelar** ("Deslize para cancelar"). Nada é enviado.
- **Deslize para cima para travar**, e você pode soltar. Toque em parar, depois ouça, apague com a lixeira ou envie.
- Com menos de um segundo, nada é enviado, e "Segure para gravar" aparece acima da caixa.
- Uma gravação pode ter até 3 minutos. Aos 3:00 ela para sozinha e espera você enviar.
- Com um leitor de tela ligado, ou com texto em 1.5 vez o tamanho ou maior, não há nada para segurar: toque para começar (**Gravar uma mensagem de voz**) e depois toque em parar.

Na primeira vez, segurar o microfone apenas pede ao celular que deixe o BeanPool usá-lo. Nunca pergunta antes disso. Se o microfone está desativado para o BeanPool, o app diz "O microfone está desativado para o BeanPool" com **Abrir Configurações**.

Trocar para outro app interrompe uma gravação e a guarda para você enviar ou apagar: ela nunca é enviada sozinha. Sair da conversa descarta uma gravação que você não enviou. Se uma mensagem de voz não puder ser enviada, o app diz "Mensagem de voz não enviada" e guarda a gravação, para você tentar de novo.

## Gravar no app web

Clique no microfone para começar e pare quando terminar. Depois ouça, apague ou envie. O primeiro clique pede ao navegador que deixe o site usar o microfone. Se o navegador recusar, o app web diz "O microfone está desativado para este site. Permita nas configurações do site no navegador e tente novamente." Com menos de um segundo, nada é enviado: "Curto demais para enviar. Grave por pelo menos um segundo."

- **O Firefox, e o Brave no Android,** gravam com o gravador próprio do app web, que cria o mesmo tipo de arquivo que o celular. Ele é baixado do servidor da sua comunidade na primeira vez que você clica no microfone ali, e nunca antes. Se não carregar, o app web diz "O gravador de voz não carregou neste navegador. Nada foi gravado. Você ainda pode digitar uma mensagem."
- **Um navegador que não consegue gravar de jeito nenhum** mostra "Este navegador não grava mensagens de voz. O app do celular grava." no lugar do microfone.
- **A página de uma comunidade aberta por http simples**, como numa rede doméstica, também não grava: "Não é possível gravar mensagens de voz neste endereço. O app do celular grava."

## Ouvir

- Toque em reproduzir. Arraste ao longo da onda para avançar ou voltar.
- O botão de velocidade passa por 1×, 1.5×, 2×, e lembra sua escolha.
- Quando uma termina, a mensagem de voz que vem logo depois na conversa toca sozinha, se não for sua e você ainda não a tiver ouvido. Só uma toca por vez.
- No celular, ela toca pelo alto-falante, mesmo com o celular no silencioso. Para quando você sai da conversa ou troca para outro app. No app web, para quando você sai da conversa.
- Ninguém é avisado de que você ouviu. Os dois vistos azuis continuam indicando que uma mensagem foi lida.

No celular, sua lista de conversas mostra "🎤 Mensagem de voz"; um cartão de conversa no Início e uma resposta citada também mostram, nos dois apps. Um alerta diz só "Você tem uma nova mensagem." (em um grupo, "Nova mensagem em um dos seus grupos.").

Mensagens de voz não podem ser editadas. Você pode excluir uma das suas, como qualquer mensagem: veja "Mensagens".

Se uma mensagem de voz não toca, ela diz por quê: "Não é possível reproduzir esta mensagem de voz." (no app web, "Esta mensagem de voz não pode ser reproduzida neste navegador." onde o navegador não consegue tocar o som), ou "Mensagem de voz indisponível. Toque para tentar novamente."

## Por quanto tempo é guardada

O servidor da sua comunidade guarda uma mensagem de voz por 30 dias e depois apaga o som. A mensagem continua na conversa.

- **No celular**, os sons que você enviou ou ouviu ficam guardados no celular, até 200 MB, e os mais antigos saem primeiro. Uma mensagem de voz que você ouviu lá continua tocando depois dos 30 dias.
- **No app web**, nada é guardado no navegador. Depois de 30 dias, e em um celular que nunca a ouviu, a mensagem diz "Esta mensagem de voz não está mais no servidor."
- Uma mensagem de voz denunciada na conversa de um grupo é guardada para os moderadores enquanto a denúncia espera.

Mensagens de voz contam para as fotos que você pode enviar em um dia (100 MB por dia, a menos que sua comunidade defina outro valor). Passado esse limite, o app diz "Você compartilhou muitas fotos hoje. Tente novamente amanhã."

## O que é privado

Uma mensagem de voz é protegida no seu celular ou no seu navegador antes de ser enviada, com as mesmas chaves de uma foto naquela conversa, e assinada por você. O servidor da sua comunidade não consegue ouvi-la. Ele sabe o tamanho dela, o que indica mais ou menos a duração, e quem a enviou a quem, e quando. A duração e a onda ficam dentro da proteção.

Você pode denunciar uma mensagem de voz como qualquer mensagem (veja "Denunciar problema"). Os moderadores da sua comunidade ainda não conseguem tocar em Configurações uma mensagem de voz denunciada: veem que ela foi denunciada, quem a enviou e o seu motivo.

Excluir sua conta apaga do servidor da sua comunidade todas as mensagens de voz que você enviou. Veja "Sair ou excluir sua conta".
