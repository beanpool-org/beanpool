---
slug: key-changed
title: Se a chave do chat mudou
summary: O que significa a linha cinza sobre uma chave alterada, como conferir um código de chave com a pessoa e o que faz Marcar como verificado.
related: messages, your-12-words, people
source-hash: 1d4e5fca22d88b3d
---

## O que isso significa

Toda mensagem entre duas pessoas é protegida para que apenas o celular da outra pessoa possa abri-la. Ela é protegida pela **chave** dessa pessoa, não pelo nome dela. Sua comunidade lista qual chave pertence à pessoa, e seu celular se lembra de qual chave tem usado para proteger sua conversa.

Quando sua comunidade lista uma nova chave para a pessoa, o que seu celular faz depende de uma coisa só: se você marcou a pessoa como verificada neste celular.

## Alguém que você não marcou como verificado

A conversa continua com a nova chave. Seu celular escreve uma linha cinza na conversa, por exemplo: **A chave de Ben mudou. Isso geralmente significa que a pessoa voltou a entrar na conta em um celular novo. Toque para ver o código de chave.**

Nada é pausado, a conversa não recebe nenhuma etiqueta em **Bate-papo**, e suas mensagens anteriores continuam legíveis. A linha está ali para informar você, não para alertar. Toque nela para ver o código de chave da pessoa.

## Por que uma chave pode mudar

- **A pessoa voltou a entrar na conta em um celular novo.** Esse é o motivo mais comum. Um administrador passou a conta dela para o celular novo, então ela tem uma nova chave.
- **Algo está errado.** O servidor de uma comunidade lista quem está em cada conversa. Um servidor que quisesse ler suas mensagens poderia colocar a chave de outra pessoa por trás do nome do seu amigo. O nome parece correto, mas a chave não.

Seu celular não consegue distinguir esses casos sozinho. Você consegue, usando o código de chave.

## Conferir o código de chave de alguém

- Na conversa, toque em **⋯** no topo e depois em **Código de chave**. Tocar na linha cinza também abre essa tela.
- Você vê o código de chave da pessoa: 20 dígitos divididos em cinco grupos de quatro.
- Peça para a pessoa ler para você o **Meu código de chave**. No app para celular, ele fica em **Configurações**, em **Proteção da conta**. No app web, fica em **Configurações**, em **Conta e identidade**.
- Confira o código **pessoalmente ou por chamada de áudio ou vídeo** em que você tenha certeza de que é ela. Não confira por mensagem no BeanPool: se a chave estiver errada, quem responde também estará.
- Se todos os dígitos coincidirem, esta conversa é realmente com ela. Então você pode tocar em **Marcar como verificado**.

O código não é segredo. É seguro lê-lo em voz alta.

## Marcar como verificado

**Marcar como verificado** faz seu celular perguntar a você antes de enviar para uma nova chave dessa pessoa. A tela do código de chave passa a mostrar **Verificado ✓**, e o topo da conversa também, ao lado de **🔒 Criptografia de ponta a ponta**, abaixo do nome dela.

A marca é da chave da pessoa e vale em todas as comunidades deste celular: qualquer conversa com essa mesma chave, em qualquer uma das suas comunidades, também mostra **Verificado ✓**, sem um segundo toque. Ela fica guardada apenas neste celular. O app web não tem essa marca, e redefinir a memória do bate-papo de uma comunidade (abaixo) não a remove.

Para desfazer, abra **Código de chave** em uma conversa com a pessoa, toque em **Remover verificação** e confirme com **Remover verificação**. Isso desfaz a marca dessa chave em todas as comunidades deste celular.

## Se a chave de alguém que você marcou como verificado mudar

Seu celular para e pergunta a você, em vez de enviar para a nova chave. No topo da conversa, você vê **A chave de “Ben” mudou.** O aviso começa com **Você marcou Ben como pessoa verificada, então este celular pergunta antes de enviar para uma chave nova.** e mostra o novo código de chave.

A caixa de mensagem fica esmaecida, e acima dela aparece **A chave de Ben mudou, por isso os envios estão pausados.** Uma mensagem da nova chave exibe **Enviado com a nova chave. Será exibido após você continuar.** até que você decida. A conversa mostra a etiqueta **chave mudou** em **Bate-papo**.

Confira o novo código com a pessoa, como descrito acima. Se todos os dígitos coincidirem, marque **Confirmei com Ben: o código de chave em Configurações coincide com este.** e depois toque em **Continuar com a nova chave**. A partir daí, suas mensagens vão para a nova chave, Ben continua **Verificado ✓**, o aviso e a etiqueta desaparecem, e suas mensagens anteriores continuam legíveis.

Se o código não coincidir, ou se você não puder conferir, toque em **Agora não**. Nada é enviado e nada muda. A conversa fica pausada até você continuar: sua comunidade mantém uma única conversa para vocês dois, portanto iniciar uma nova conversa com a mesma pessoa abre esta mesma conversa.

Se o código não coincidir, não continue. Avise a pessoa e os administradores da sua comunidade: alguém pode estar tentando ler suas mensagens.

Na tela do código de chave, **Remover verificação** também encerra a pausa: a conversa continua com a nova chave, sem a conferência.

Se você tem a mesma pessoa em mais de uma comunidade, a conversa de cada comunidade pergunta a você separadamente, quando aquela comunidade lista a nova chave da pessoa. Uma comunidade que ainda lista a chave que você conferiu continua como antes: a lista de uma comunidade nunca pausa uma conversa em outra.

## Se a comunidade informar uma data

Quando a comunidade pode comprovar que a conta teve sua chave alterada, o aviso informa isso, por exemplo: **Esta comunidade informa que a conta foi reconfigurada com nova chave em 3 de out de 2026.** Isso ajuda a entender o que aconteceu, mas não substitui conferir o código: um servidor também poderia dizer isso.

## Se não houver chave para continuar

Às vezes a comunidade não lista uma única chave para a pessoa em uma conversa entre duas pessoas: ela lista várias, ou nenhuma. Então não há ninguém para quem proteger suas mensagens, quer você tenha marcado a pessoa como verificada ou não. O aviso informa isso e oferece apenas **Agora não**, nada é enviado, e a conversa mostra a etiqueta **chave mudou** em **Bate-papo**. A tela do código de chave diz **Esta comunidade não lista uma chave única para Ben nesta conversa, portanto o envio fica em espera.**

Fale com a pessoa pessoalmente ou por chamada. Seu celular verifica a conversa novamente por conta própria quando a lista da comunidade muda, e uma nova conversa com a mesma pessoa é esta mesma conversa.

Se o seu celular também não conseguiu associar as mensagens anteriores a uma única chave, acima da caixa de mensagem aparece **Este celular não consegue associar esta conversa a uma única chave, por isso os envios foram desativados. O que você lê aqui pode não ser da pessoa.**, e a tela do código de chave não tem código para mostrar.

## Depois de restaurar ou configurar o celular de novo

Seu celular verifica cada conversa em relação às mensagens anteriores que guarda. Se essas mensagens vieram de uma chave mais antiga do que a que a sua comunidade lista agora, a conversa continua com a chave listada, as mensagens anteriores continuam legíveis e a linha cinza aparece uma vez.

Se o seu celular não conseguir associar algumas delas a nenhuma chave, a conversa continua mesmo assim com a chave que a sua comunidade lista, sem linha. Uma mensagem que ele não conseguiu abrir exibe **Esta mensagem não pôde ser verificada, por isso não é exibida.** Ela continua assim.

## Memória do bate-papo

Seu celular guarda uma pequena memória para cada comunidade: com qual chave cada uma das suas conversas é feita e quais conversas são privadas. Quem você marcou como verificado fica guardado à parte, uma única vez para todas as suas comunidades. A memória fica guardada no aparelho. Ela permanece no aparelho quando você sai da conta, portanto sair e entrar de novo não a apaga. O celular nunca a redefine sozinho.

Você pode redefini-la para uma comunidade: abra **Configurações**, toque em **Memória do bate-papo** em **Conta e identidade**, toque em **Redefinir** ao lado da comunidade, leia o aviso e toque em **Redefinir** novamente. O app direciona você para cá apenas quando informa que não conseguiu ler essa memória e tentar de novo não resolveu.

Após a redefinição, seu celular verifica todas as conversas daquela comunidade novamente desde o início, a partir das mensagens que guarda, como faz após uma restauração.

O aviso diz o que pode mudar antes de você confirmar. Uma conversa que estava pausada por troca de chave pode se abrir com a nova chave. Uma conversa privada que havia sumido de Bate-papo pode voltar como uma conversa em grupo que a comunidade pode ler. Confira o código de chave, ou quem participa da conversa, antes de enviar. As pessoas que você marcou como verificadas continuam verificadas.

Isso ocorre no aplicativo para celular. O app web não tem memória de bate-papo.

## No app web

O app web não memoriza chaves. Cada vez que você envia, ele protege sua mensagem com a única chave que a sua comunidade lista para a pessoa, e se ela listar várias ou nenhuma, sua mensagem não é enviada. Por isso ele não mostra linha cinza nem aviso, e não tem **Marcar como verificado**: alguém que você marcou como verificado no celular não tem pausa no app web.

Mesmo assim, você pode ler códigos de chave lá. O **Meu código de chave** fica em **Configurações**, em **Conta e identidade**. Em uma conversa entre duas pessoas, o menu **⋮** tem **Código de chave**: ele mostra o código da pessoa e diz que o navegador não memoriza códigos de chave.

## O que o seu celular pode verificar e o que ele não pode

Para alguém que você não marcou como verificado, a lista da sua comunidade decide a chave cada vez que ela muda, e o seu celular informa você com a linha cinza. Em um celular que já tinha a conversa, uma chave alterada sempre deixa a linha. Um celular que você acabou de restaurar pode ser enganado: um servidor que retém as mensagens mais antigas não deixa linha.

A linha não consegue distinguir um celular novo de uma chave trocada. Só o código de chave consegue, e só **Marcar como verificado** faz seu celular parar na próxima vez. Se uma conversa é importante para você, confira o código pessoalmente, ou em uma chamada em que você tenha certeza de que é a pessoa, e marque-a como verificada.
