// ==========================================
// CONFIGURATION SUPABASE
// (la cle "publishable" est faite pour etre publique)
// ==========================================

const SUPABASE_URL = "https://eticvoinohioizkfsaeb.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_PCMuzeZcCOliF0abGfo7iQ_MXwCEral";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
);

// Le code d'acces marche 10 minutes avant le debut (meme regle que verifier-code)
const ACCES_AVANCE_MS = 10 * 60 * 1000;

// ==========================================
// DONNEES EN MEMOIRE
// ==========================================

let places = [];          // lignes de la table "places"
let creneaux = [];        // { place_id, debut: Date, fin: Date }
let creneauxDisponibles = true;

// ==========================================
// OUTILS
// ==========================================

function echapperHTML(texte) {
    return String(texte).replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[caractere]);
}

function heure(date) {
    return date.toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
}

function jourCourt(date) {
    return date.toLocaleDateString("fr-BE", { weekday: "short", day: "numeric", month: "short" });
}

function memeJour(a, b) {
    return a.toDateString() === b.toDateString();
}

function libelleCreneau(c) {
    const texte = `${heure(c.debut)} – ${heure(c.fin)}`;
    return memeJour(c.debut, new Date()) ? texte : `${jourCourt(c.debut)} · ${texte}`;
}

function deuxChiffres(n) {
    return String(n).padStart(2, "0");
}

function creneauxDePlace(placeId) {
    return creneaux
        .filter(c => c.place_id === placeId)
        .sort((a, b) => a.debut - b.debut);
}

// ==========================================
// ETAT D'UNE PLACE : libre / reservee / occupee
// ==========================================

function analyserPlace(place) {
    const maintenant = Date.now();
    const liste = creneauxDePlace(place.id);

    const actif = liste.find(c =>
        maintenant >= c.debut.getTime() - ACCES_AVANCE_MS &&
        maintenant < c.fin.getTime()
    );

    const prochains = liste.filter(c =>
        c !== actif && c.debut.getTime() > maintenant
    );

    let etat = "free";
    if (place.occupee === true) etat = "occupied";
    else if (actif) etat = "reserved";

    return { etat, actif, prochains };
}

// ==========================================
// CHARGEMENT DES DONNEES
// ==========================================

async function chargerPlaces() {
    const statutConnexion = document.getElementById("connection-status");
    const statutHero = document.getElementById("hero-status");

    try {
        const { data, error } = await supabaseClient
            .from("places")
            .select("*")
            .order("id", { ascending: true });

        if (error) throw error;

        places = data;
        afficherPlaces();

        statutConnexion.innerHTML = '<span class="status-dot"></span> Système connecté';
        statutConnexion.style.color = "#16845b";
        statutHero.innerHTML = '<span class="status-dot"></span> Système connecté';

    } catch (error) {
        console.error("Erreur Supabase :", error);

        statutConnexion.textContent = "Connexion indisponible";
        statutConnexion.style.color = "#d94b4b";
        statutHero.textContent = "Connexion indisponible";

        document.getElementById("parking-grid").innerHTML =
            '<p class="loading">Impossible de récupérer les données du parking.</p>';
    }
}

async function chargerCreneaux() {
    try {
        const { data, error } = await supabaseClient.rpc("creneaux_reserves");
        if (error) throw error;

        creneaux = data.map(c => ({
            place_id: Number(c.place_id),
            debut: new Date(c.debut),
            fin: new Date(c.fin)
        }));
        creneauxDisponibles = true;

    } catch (error) {
        console.warn("Creneaux indisponibles (fonction SQL creneaux_reserves creee ?)", error);
        creneaux = [];
        creneauxDisponibles = false;
    }

    afficherPlaces();
    majCreneauxFormulaire();
    verifierConflit();
}

// ==========================================
// AFFICHAGE DES PLACES
// ==========================================

function afficherPlaces() {
    if (!places.length) return;

    const grille = document.getElementById("parking-grid");

    let libres = 0;
    let reservees = 0;
    let occupees = 0;

    const cartes = places.map(place => {
        const { etat, actif, prochains } = analyserPlace(place);

        if (etat === "free") libres++;
        if (etat === "reserved") reservees++;
        if (etat === "occupied") occupees++;

        const badge = { free: "LIBRE", reserved: "RÉSERVÉE", occupied: "OCCUPÉE" }[etat];
        const icone = { free: "🅿️", reserved: "⏳", occupied: "🚗" }[etat];

        let info;
        if (!creneauxDisponibles) {
            info = etat === "occupied" ? "Véhicule présent sur la place" : "Réservations indisponibles";
        } else if (etat === "occupied" && actif) {
            info = `Véhicule arrivé · réservation jusqu'à ${heure(actif.fin)}`;
        } else if (etat === "occupied") {
            info = "Véhicule présent · aucune réservation en cours";
        } else if (etat === "reserved") {
            info = `Réservée de ${heure(actif.debut)} à ${heure(actif.fin)} · en attente du véhicule`;
        } else {
            info = "Aucune réservation en cours";
        }

        let blocProchains = "";
        if (creneauxDisponibles && prochains.length) {
            const pastilles = prochains
                .slice(0, 3)
                .map(c => `<span class="chip busy">${echapperHTML(libelleCreneau(c))}</span>`)
                .join("");
            const suite = prochains.length > 3
                ? `<span class="chip">+${prochains.length - 3}</span>` : "";

            blocProchains = `
                <div class="card-upcoming">
                    <p>PROCHAINES RÉSERVATIONS</p>
                    <div class="chips">${pastilles}${suite}</div>
                </div>`;
        }

        return `
            <article class="parking-card ${etat}">
                <div class="card-top">
                    <h3>${echapperHTML(place.nom || "Place " + place.id)}</h3>
                    <span class="badge">${badge}</span>
                </div>

                <div class="card-icon">${icone}</div>

                <p class="card-info">${echapperHTML(info)}</p>

                ${blocProchains}

                <div class="card-distance">
                    <span>Distance mesurée</span>
                    <strong>${place.distance_mm ?? "—"} mm</strong>
                </div>
            </article>`;
    });

    grille.innerHTML = cartes.join("");

    document.getElementById("total-places").textContent = places.length;
    document.getElementById("available-places").textContent = libres;
    document.getElementById("reserved-places").textContent = reservees;
    document.getElementById("occupied-places").textContent = occupees;

    document.getElementById("last-update").textContent =
        "Dernière actualisation : " + new Date().toLocaleTimeString("fr-BE");
}

// ==========================================
// FORMULAIRE : CRENEAUX DEJA RESERVES
// ==========================================

const formulaire = document.getElementById("reservation-form");
const champPlace = document.getElementById("place-id");
const champDate = document.getElementById("date-reservation");
const champHeure = document.getElementById("heure-reservation");
const boutonReserver = document.getElementById("btn-reserver");
const messageConflit = document.getElementById("conflit-message");

function dateLocale(date) {
    return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}

// On ne peut pas reserver dans le passe
champDate.min = dateLocale(new Date());

function majCreneauxFormulaire() {
    const panneau = document.getElementById("creneaux-reserves");
    const placeId = Number(champPlace.value);
    const date = champDate.value;

    if (!placeId || !date) {
        panneau.innerHTML =
            '<p class="slots-hint">Choisissez une place et une date pour voir les créneaux déjà pris.</p>';
        return;
    }

    if (!creneauxDisponibles) {
        panneau.innerHTML = '<p class="slots-hint">Les créneaux réservés sont indisponibles pour le moment.</p>';
        return;
    }

    const debutJour = new Date(`${date}T00:00:00`);
    const finJour = new Date(debutJour);
    finJour.setDate(finJour.getDate() + 1);

    const liste = creneauxDePlace(placeId)
        .filter(c => c.debut < finJour && c.fin > debutJour);

    if (!liste.length) {
        panneau.innerHTML = '<div class="slot-empty">✓ Aucune réservation ce jour-là : la place est libre toute la journée.</div>';
        return;
    }

    panneau.innerHTML = liste.map(c => `
        <div class="slot-row">
            <span>${heure(c.debut)} – ${heure(c.fin)}</span>
            <small>RÉSERVÉ</small>
        </div>`).join("");
}

function debutChoisi() {
    if (!champDate.value || !champHeure.value) return null;
    const debut = new Date(`${champDate.value}T${champHeure.value}:00`);
    return Number.isNaN(debut.getTime()) ? null : debut;
}

function verifierConflit() {
    const placeId = Number(champPlace.value);
    const debut = debutChoisi();

    messageConflit.hidden = true;
    boutonReserver.disabled = false;

    if (!placeId || !debut || !creneauxDisponibles) return;

    const fin = new Date(debut.getTime() + 60 * 60 * 1000);
    const conflit = creneauxDePlace(placeId).find(c => debut < c.fin && fin > c.debut);

    if (conflit) {
        messageConflit.textContent =
            `Ce créneau chevauche une réservation existante (${libelleCreneau(conflit)}). Choisissez une autre heure.`;
        messageConflit.hidden = false;
        boutonReserver.disabled = true;
    }
}

[champPlace, champDate, champHeure].forEach(champ => {
    champ.addEventListener("input", () => {
        majCreneauxFormulaire();
        verifierConflit();
    });
});

document.getElementById("btn-bientot").addEventListener("click", () => {
    const bientot = new Date(Date.now() + 2 * 60 * 1000);
    champDate.value = dateLocale(bientot);
    champHeure.value = `${deuxChiffres(bientot.getHours())}:${deuxChiffres(bientot.getMinutes())}`;
    majCreneauxFormulaire();
    verifierConflit();
});

// ==========================================
// RESERVATION
// ==========================================

formulaire.addEventListener("submit", async function (event) {
    event.preventDefault();

    const message = document.getElementById("reservation-message");
    message.className = "";

    const nom = document.getElementById("nom-client").value.trim();
    const email = document.getElementById("email-client").value.trim();
    const placeId = Number(champPlace.value);
    const debut = debutChoisi();

    if (!nom || !email || !placeId || !debut) {
        message.className = "error";
        message.textContent = "Veuillez remplir tous les champs.";
        return;
    }

    if (debut <= new Date()) {
        message.className = "error";
        message.textContent = "Choisissez une date et une heure dans le futur.";
        return;
    }

    // Duree fixe : une heure
    const fin = new Date(debut.getTime() + 60 * 60 * 1000);

    boutonReserver.disabled = true;
    boutonReserver.textContent = "Réservation en cours...";
    message.textContent = "";

    try {
        const { data, error } = await supabaseClient.functions.invoke(
            "creer-reservation",
            {
                body: {
                    place_id: placeId,
                    nom_client: nom,
                    email: email,
                    debut: debut.toISOString(),
                    fin: fin.toISOString()
                }
            }
        );

        if (error) {
            // On essaie de lire le vrai message renvoye par la fonction
            let detail = null;
            try { detail = await error.context.json(); } catch (_) { /* ignore */ }
            throw new Error(detail?.message || "Réservation impossible.");
        }

        if (!data || data.erreur || data.error || data.succes === false) {
            throw new Error(data?.message || data?.erreur || data?.error || "Réservation impossible.");
        }

        if (data.code) {
            // La fonction ne renvoie le code que si l'e-mail n'a pas pu partir
            message.className = "warning";
            message.innerHTML = `
                Réservation confirmée, mais l'e-mail n'a pas pu être envoyé.<br>
                Notez votre code d'accès : <strong>${echapperHTML(data.code)}</strong>
            `;
        } else {
            message.innerHTML = `
                Réservation confirmée ! 🎉<br>
                Votre code d'accès à 4 chiffres a été envoyé à
                <strong>${echapperHTML(email)}</strong>.<br>
                Pensez à vérifier vos courriers indésirables.
            `;
        }

        formulaire.reset();
        champDate.min = dateLocale(new Date());

        await chargerCreneaux();
        chargerPlaces();

    } catch (error) {
        console.error("Erreur réservation :", error);

        message.className = "error";
        message.textContent =
            error.message || "Une erreur est survenue. Veuillez réessayer.";

    } finally {
        boutonReserver.textContent = "Confirmer la réservation";
        verifierConflit();
    }
});

// ==========================================
// ACTUALISATION AUTOMATIQUE
// ==========================================

chargerCreneaux();
chargerPlaces();

setInterval(chargerPlaces, 2000);      // etat des capteurs
setInterval(chargerCreneaux, 10000);   // reservations
