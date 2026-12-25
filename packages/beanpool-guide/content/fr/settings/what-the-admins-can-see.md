---
slug: what-the-admins-can-see
title: Ce que voient les admins
summary: Qui peut voir votre solde et votre ligne de crédit, et que chaque consultation est enregistrée. Dans une communauté où les admins tiennent une liste des noms : ce qu’elle contient sur vous, qui peut la lire et ce que signifie être confirmé.
related: privacy, joining, leaving-or-deleting, admins-ai-assistants, how-your-community-works, credit-line, credit-risk
source-hash: c7d892dd8faa02bd
---

## Qui peut voir votre solde et votre ligne de crédit

Dans une communauté avec des haricots, l'écran d'inscription et « Fonctionnement de la communauté » indiquent :

« Les personnes qui accordent du crédit ici (les propriétaires, les administrateurs et les parrains) peuvent voir votre solde et votre ligne de crédit, et chaque consultation est enregistrée. »

Un **parrain** est un membre à qui un propriétaire ou le comité de crédit a attribué un **Budget de parrainage** : ce qui peut être accordé à d'autres membres comme ligne de crédit quand on se porte garant pour eux, et non des haricots ni de quoi dépenser pour soi. Les propriétaires et les administrateurs accordent du crédit de par leur rôle. Il n'y a rien à accepter et rien à retirer, et cela ne nécessite aucun registre des noms : c'est pareil, qu'un administrateur vous ait confirmé ou non.

- **Ce que voit toute personne qui accorde du crédit :** votre ligne de crédit et la part que vous pouvez en utiliser maintenant, vos Offres actives, votre solde avec son signe et son montant (plus ou moins), la part de votre ligne que vous utilisez, et votre risque de crédit avec les raisons que toute personne qui accorde du crédit peut lire. Voir « Risque de crédit : d’où il vient ».
- **Ce que seuls les propriétaires et les administrateurs voient :** de quoi votre ligne est faite (le plancher connu, les parrainages et ce que vous avez gagné), qui vous a confirmé et qui vous a parrainé, une suspension de votre ligne de crédit, et les raisons qui en découlent : un circuit fermé, un litige tranché par un administrateur, la date de votre dernière vente, et comment s'en sortent les personnes que vous avez parrainées.
- **Ce qu'aucune personne qui accorde du crédit ne voit :** vos échanges, ni aucun historique. Ces personnes voient votre solde actuel. Un seul chiffre remonte dans le temps : pendant 30 jours, le mot du risque de crédit compte la dette qu'un don de haricots a remboursée, et indique combien, jamais qui a envoyé le don ni quand. Cela n'apparaît jamais dans une notification, et ce n'est pas conservé sur leur téléphone : l'affichage ne vit qu'en mémoire tant que l'écran est ouvert.
- **Qui n'en voit rien :** un membre qui n'accorde pas de crédit, et un modérateur. Leurs applications ne le demandent jamais. Rien de tout cela n'apparaît non plus sur la communauté globale, ni dans une communauté où les haricots sont désactivés.
- **Cela s'arrête avec le budget.** Le serveur de votre communauté décide à chaque requête. Quand un propriétaire ou le comité de crédit met fin au rôle d'un parrain, ce parrain ne voit plus rien dès la requête suivante.

**Chaque consultation est enregistrée :** qui a regardé, qui a été regardé, quel jour et à quel titre (propriétaire, administrateur ou parrain). Il y a une ligne par personne, par endroit et par jour : une page de 30 personnes donne 30 lignes la première fois dans la journée, et aucune si on la consulte de nouveau. Une ligne est écrite avant la réponse : une consultation qui ne peut pas être enregistrée ne reçoit pas de réponse. L'enregistrement ne contient aucun solde. Chaque propriétaire et chaque administrateur peut le lire dans Paramètres, à côté du journal des consultations de soldes : regroupé par personne qui a regardé et par jour, et sur le panneau d'un membre. Un parrain ne peut pas le lire. On ne vous montre pas les noms, mais on vous indique que les consultations sont enregistrées et que les propriétaires et les administrateurs peuvent dire qui. Une ligne est conservée 12 mois, puis elle disparaît.

**Vous pouvez lire ce que voient de vous les personnes qui accordent du crédit.** Sur votre Registre, **Ce que voient les personnes qui accordent du crédit** montre la réponse qu'un parrain obtient à votre sujet, ainsi que cette phrase. Ce que seuls les propriétaires et les administrateurs voient n'y figure pas : signaler un circuit fermé aux personnes qui en font partie ne ferait que les avertir.

## Le registre des noms

Les administrateurs de certaines communautés tiennent un **registre des noms** : qui sont les membres, sous leur identité réelle, tout comme un comité de SEL (système d'échange local) tient une liste d'adhérents. Toutes les communautés n'en tiennent pas un. Demandez à vos administrateurs si c'est le cas de la vôtre.

Une fiche contient votre nom et, parfois, une courte note rédigée par un administrateur, indiquant par exemple comment la communauté vous connaît. Rien d'autre : ni adresse, ni date de naissance, ni numéro de pièce d'identité.

Un administrateur peut ajouter votre nom à la liste au moment de vous inviter.

## Qui peut le lire

**Uniquement les propriétaires et administrateurs de votre communauté, sur leurs propres téléphones.** Votre nom est scellé cryptographiquement sur le téléphone d'un administrateur avant d'être transmis au serveur de votre communauté. Le serveur ne conserve que du texte brouillé : une sauvegarde, une copie, BeanPool, ou toute personne qui déroberait la base de données ne détient rien de lisible.

Quiconque gère le serveur ne peut pas le lire. Les téléphones des administrateurs ne transmettent les clés de la liste qu'aux administrateurs dont le téléphone a été vérifié par un autre administrateur, par appel ou en personne, et n'acceptent de nouvelles clés que de leur part. Cette sécurité repose sur les administrateurs : un administrateur qui vérifierait le mauvais téléphone, un téléphone d'administrateur auquel un tiers accède, ou un téléphone perdu avant que les administrateurs ne révoquent sa clé, peut permettre à quelqu'un d'autre de lire les noms. Il en va de même si la personne gérant le serveur empêche le téléphone d'un administrateur d'apprendre qu'un autre administrateur a été retiré : tant qu'il ne l'a pas appris, ce qu'il écrit peut être lu avec les clés que détenait l'administrateur retiré. Un administrateur dont le téléphone affiche toujours l'administrateur retiré supprime sa clé manuellement, et ce téléphone génère alors une nouvelle clé sans lui ou cesse d'écrire.

**Les autres membres ne voient pas ces noms.** Ils voient votre nom BeanPool habituel, comme toujours.

Un administrateur peut créer une copie PDF de la liste sur son téléphone, pour la conserver en sécurité. Une fois générée, sa garde lui incombe, comme pour une liste papier. Chaque fois que la liste est ouverte ou copiée, les autres administrateurs peuvent voir qui l'a fait et à quel moment.

## Être confirmé

Un administrateur peut vous **confirmer** : il atteste que votre compte correspond bien à la personne inscrite sur votre fiche. Seule une personne qui vous connaît doit le faire, et dans certaines communautés, deux administrateurs doivent être d'accord.

- Une confirmation ne mentionne aucun nom. Le serveur consigne quel compte, quelle entrée et quel administrateur, jamais qui vous êtes.
- Il ne s'agit pas d'un badge de confiance. Cela vous donne également une ligne de crédit immédiatement, le plancher connu, à moins que le propriétaire de votre communauté ne l'ait désactivé : voir « Votre ligne de crédit ».
- Si un administrateur vous a invité nominativement, vous inscrire avec son invitation vous a confirmé sur votre fiche, par cet administrateur. « Confirmé » signifie uniquement qu'un administrateur certifie que ce compte est bien la personne désignée sur cette entrée.
- Si vous remplacez un téléphone perdu et que votre compte adopte une nouvelle clé, votre confirmation suit automatiquement.
- Si vous quittez la communauté ou supprimez votre compte, votre confirmation prend fin. Votre entrée reste sur la liste des administrateurs jusqu'à ce qu'un administrateur la supprime : demandez-leur de le faire.
- Si vous êtes confirmé et que vous partez, êtes exclu ou supprimez votre compte alors que vous devez des haricots, les Communs couvrent la dette comme toujours. La liste des administrateurs conserve également sur votre entrée une note précisant ce que vous deviez, pourquoi et quand, pendant 3 ans, et les administrateurs la voient à côté de votre nom sur leurs téléphones. Personne ne peut être confirmé sur cette fiche tant que la dette n'est pas remboursée, compensée par du travail ou effacée.

## Qui a invité qui

Chaque membre peut voir sur votre profil qui vous a invité, avec **propriétaire** ou **admin** à côté du nom de cette personne si c'est son rôle, sauf si vous avez désactivé **Montrer aux autres membres qui m’a invité** dans Paramètres. Les propriétaires et les administrateurs le voient toujours, que l'interrupteur soit activé ou non, de même que la personne qui vous a invité. Sur le profil de n'importe qui, les propriétaires et les administrateurs voient aussi **A amené** suivi d'un nombre : les personnes que ce membre a invitées, quand chacune a rejoint la communauté et si elle y est toujours. Ces consultations ne sont pas journalisées.

## Ce que la liste des noms ne montre pas aux administrateurs

La liste contient des noms, des notes, et quel compte appartient à qui. En dehors de la note susmentionnée sur une dette laissée impayée, elle ne montre à personne votre solde ni vos échanges. Les personnes qui accordent du crédit voient votre solde et votre ligne de crédit comme l'indique la section ci-dessus, et un administrateur voit votre solde dans les autres cas décrits ci-dessous, ainsi que certains de vos échanges (voir la fin de cette page). Voir « Confidentialité » pour ce que les membres et les administrateurs peuvent voir par ailleurs.

## La liste des administrateurs dans une communauté connue

Une communauté qui confirme ses membres, une **communauté connue**, fonctionne comme un SEL l'a toujours fait : les administrateurs gardent un œil sur les dettes qui deviennent trop importantes ou durent trop longtemps. L'écran d'inscription et « Fonctionnement de la communauté » indiquent comment, avec les chiffres de votre communauté. Avec les chiffres habituels, l'écran d'inscription indique le montant qu'un membre peut devoir après confirmation (le plancher connu), puis la phrase ci-dessus, puis :

« Les administrateurs tiennent aussi une liste des membres confirmés dont la dette dépasse la moitié de leur ligne de crédit, ou dont le solde est en débit sans aucune vente depuis 60 jours. »

Cela va avec le fait d'être confirmé : il n'y a rien à accepter et rien à retirer. Tant qu'un administrateur vous a confirmé :

- Si vous êtes à découvert au-delà de l'un ou l'autre seuil, votre compte apparaît sur le téléphone des administrateurs avec votre solde et votre ligne de crédit, afin qu'un administrateur qui vous connaît puisse vous en parler. Cette liste n'affiche rien d'autre sur vous, et aucun de vos échanges.
- Chaque fois qu'un administrateur ouvre cette liste, les autres administrateurs et le propriétaire peuvent voir qui l'a ouverte et à quel moment.
- Si personne ne vous a confirmé, ou si votre communauté ne confirme pas ses membres, cette liste ne vous affiche pas, à une exception près : si vous renoncez à votre confirmation alors que vous devez plus que votre ligne de crédit ordinaire, vous y restez jusqu'à ce que votre dette repasse dans les limites de cette ligne.

Seul un propriétaire peut déplacer ces deux seuils. Un seuil plus strict s'applique 14 jours après le changement, et « Fonctionnement de la communauté » indique à partir de quand ; un seuil plus souple s'applique immédiatement.

## Les autres cas où votre solde est vu

Dans n'importe quelle communauté, avec ou sans confirmation :

- **Quand votre compte est supprimé.** Dans une communauté qui vote, c'est après qu'elle a voté votre exclusion, ou après la décision d'un propriétaire parce que trop peu de membres pouvaient voter ; là où les votes sont désactivés, c'est quand un administrateur supprime votre compte. Dans n'importe quelle communauté, c'est aussi quand un propriétaire exclut un membre avec toutes les personnes que ce membre a invitées, et que vous en faites partie. L'administrateur qui règle la situation voit votre solde et le nombre d'échanges que vous avez en cours, afin que ce que vous détenez ou devez puisse être réglé. Les autres administrateurs et le propriétaire peuvent voir qui a regardé, le solde de qui, et quand.
- **Lorsque votre communauté vote sur votre exclusion.** Toutes les personnes autorisées à voter dans ce scrutin voient votre solde et votre éventuelle dette, uniquement dans le cadre de ce vote. Un administrateur ou un propriétaire qui n'a pas le droit de vote ne les y voit pas. Ces consultations ne sont pas journalisées.
- **La personne administrant le serveur de votre communauté** détient l'intégralité de sa base de données, y compris votre solde et vos échanges, ainsi que ses sauvegardes, instantanés et copies de secours.

## Ce que tout administrateur peut voir de vos échanges

Dans n'importe quelle communauté, avec ou sans confirmation, tout administrateur peut voir :

- **Un échange non encore terminé, ou réglé par un administrateur.** Les deux membres, l'annonce, le prix et les messages de la discussion privée à deux. Un administrateur ne peut pas lire une discussion privée, mais voit qui a écrit et quand. Cela permet à un administrateur de débloquer un échange en souffrance.
- **Un échange dont les haricots sont restés bloqués lors de l'exclusion d'un membre sur un ancien serveur.** Le statut de l'échange, l'annonce, le prix, ses dates, les haricots bloqués, le nombre de paiements intervenus, ainsi que le montant et la note du dernier paiement, pour qu'un propriétaire puisse apurer les haricots bloqués.
- **Les alertes de fraude mentionnant des membres,** avec les haricots. L'une désigne deux membres qui s'achètent mutuellement des biens ou services, de manière à peu près équivalente, au-delà d'une certaine limite. Elle indique le montant total en haricots et la répartition dans chaque sens. Une autre désigne un membre et les personnes qu'il a invitées, lorsque ces membres lui transfèrent des haricots au-delà d'un seuil dans un nombre de jours défini. Elle montre le total des haricots et combien de ces membres invités n'ont échangé avec personne d'autre.
- **Une alerte de fraude désignant un groupe de membres,** dont au moins la moitié sont récents, qui échangent principalement entre eux. Elle montre la part des échanges internes au groupe, sans afficher les montants en haricots.
- **Si quelqu'un s'est porté garant pour vous :** tout propriétaire ou administrateur peut ouvrir la carte de ce parrain. Elle montre que ce parrain s'est porté garant pour vous, pour combien, quand vous avez rejoint la communauté, si vous êtes sous zéro (jamais de combien), et une marque indiquant jusqu'où vont vos échanges terminés : « échange avec d’autres », « échange uniquement en interne » (seulement avec le parrain et les personnes que ses parrainages ont atteintes) ou « aucun échange pour l'instant ». La marque ne dit jamais avec qui vous avez échangé. Si vous transmettez une partie d'une ligne de crédit qu'on vous a donnée, la carte du parrain d'où elle vient ne montre que des totaux : combien a été transmis, à combien de personnes, et combien en est détenu actuellement par quelqu'un sous zéro. Elle ne dit jamais qui l'a donnée ni qui la détient.

**Chaque consultation de l'un de ces échanges est journalisée :** qui a consulté, quand, et quels échanges. **Une consultation des alertes mentionnant un membre est journalisée** la première fois que chaque administrateur les ouvre, puis à la première consultation de cet administrateur après 24 heures ; les consultations entre les deux n'ajoutent aucune ligne. Le propriétaire et les administrateurs peuvent consulter ce journal dans Santé de la communauté, sous forme d'une liste distincte à côté de celle des consultations de soldes. Une consultation effectuée au moyen d'un jeton d'automatisation (un script configuré par un propriétaire) l'indique : la ligne mentionne « by token » et le nom du jeton, à côté du propriétaire qui l'a créé. **Une consultation de la carte d'un parrain est aussi journalisée,** dans le journal du plancher connu, que chaque propriétaire et chaque administrateur peut lire : la première fois que chaque administrateur ouvre cette carte, puis à la première consultation de cet administrateur après 24 heures.

Les statistiques des membres que voient les administrateurs indiquent combien d'annonces chaque membre a en ligne et combien de messages chaque membre a envoyés, et pour les échanges seulement les totaux de toute la communauté : combien d'échanges ont été terminés ou annulés et ce que représentaient les échanges terminés, jamais ceux d'un seul membre. Santé de la communauté montre aussi au propriétaire et aux administrateurs jusqu'où vont les nouveaux membres, dans l'ensemble : combien ont atteint un premier échange, par paliers de 5, et combien de temps cela a pris en général. Cela ne nomme personne, et n'affiche aucun nombre de premiers échanges ni aucune durée typique pour moins de 5 personnes.

Chaque membre, administrateurs inclus, voit le **profil de confiance** de chaque membre : combien de ses échanges ont été finalisés et combien ont été annulés, la proportion finalisée, combien de paiements en haricots il a envoyés ou reçus de membres plus les échanges menés à terme, avec combien de membres distincts il a effectué des paiements ou des échanges, combien de paiements et d'échanges il a réalisés avec le membre qui consulte son profil, et ses Points de confiance. Cela n'est pas consigné dans un journal, car chaque membre peut le voir.

Rien d'autre de vos échanges.

## Le forum et les messages vocaux

Les propriétaires, administrateurs et modérateurs de votre communauté peuvent lire chaque sujet et chaque réponse de son forum, ainsi que ses photos : le forum n'est pas verrouillé comme un chat. Ces personnes voient aussi les signalements sur les publications du forum et, sur la communauté globale, les premiers sujets en attente d'un premier examen. Voir « Le forum ».

Un message vocal dans une conversation avec une seule personne ou dans le chat d'un groupe verrouillé est verrouillé comme une photo : ces personnes ne peuvent pas l'écouter. Voir « Messages vocaux ».

## L'assistant IA d'un administrateur

Un propriétaire ou un administrateur peut connecter son propre assistant IA au serveur pour l'aider. Cet assistant en voit moins que la personne qu'il aide : jamais vos messages, votre solde, vos échanges, vos clés, vos photos ni le registre des noms, et jamais l'auteur d'un signalement. Voir « Assistant IA d'un admin ».

## Se renseigner sur votre fiche

Vous pouvez demander à vos administrateurs ce que contient votre fiche, pour la faire rectifier ou la supprimer si vous ne faites plus partie de la communauté. Ce sont eux qui conservent la liste, et non BeanPool.

## Changements des règles de la communauté

Les propriétaires de votre communauté peuvent changer ces règles (par exemple qui peut rejoindre, les haricots et les demandes de message), et les membres sont automatiquement avertis sur l'Accueil chaque fois qu'une règle change. Voir « Fonctionnement de la communauté ».
