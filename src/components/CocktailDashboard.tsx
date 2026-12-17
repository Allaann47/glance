import { useMemo, useState } from 'preact/hooks';
import './cocktail.css';

type Cocktail = {
  id: string;
  name: string;
  spirit: string;
  description: string;
  ingredients: string[];
  method: string[];
  glass: string;
  garnish: string;
  strength: string;
};

var COCKTAILS: Cocktail[] = [
  { id: 'old-fashioned', name: 'Old Fashioned', spirit: 'Whiskey', description: 'A timeless balance of bourbon, bitters and a touch of sweetness.', ingredients: ['2 oz bourbon or rye', '¼ oz rich simple syrup', '2–3 dashes Angostura bitters', 'Orange peel'], method: ['Add whiskey, syrup and bitters to a mixing glass with ice.', 'Stir until chilled and properly diluted.', 'Strain over a large ice cube.', 'Express an orange peel over the glass and garnish.'], glass: 'Rocks glass', garnish: 'Orange peel', strength: 'Spirit-forward' },
  { id: 'espresso-martini', name: 'Espresso Martini', spirit: 'Vodka', description: 'Silky, rich espresso with a smooth coffee finish.', ingredients: ['1½ oz vodka', '1 oz fresh espresso, cooled', '¾ oz coffee liqueur', '¼ oz simple syrup'], method: ['Add all ingredients to a shaker filled with ice.', 'Shake hard until deeply chilled and foamy.', 'Double-strain into a chilled coupe.', 'Garnish with three coffee beans.'], glass: 'Coupe', garnish: 'Three coffee beans', strength: 'Bold' },
  { id: 'margarita', name: 'Classic Margarita', spirit: 'Tequila', description: 'Bright lime, clean tequila and a little orange sweetness.', ingredients: ['2 oz blanco tequila', '1 oz fresh lime juice', '¾ oz orange liqueur', '¼ oz agave syrup, to taste'], method: ['Salt half the rim of a rocks glass if desired.', 'Shake all ingredients with ice.', 'Strain over fresh ice or serve up in a chilled coupe.', 'Garnish with a lime wheel.'], glass: 'Rocks or coupe', garnish: 'Lime wheel', strength: 'Bright & crisp' },
  { id: 'negroni', name: 'Negroni', spirit: 'Gin', description: 'A beautifully bittersweet Italian aperitivo classic.', ingredients: ['1 oz gin', '1 oz Campari', '1 oz sweet vermouth'], method: ['Add all ingredients to a mixing glass with ice.', 'Stir until cold and silky.', 'Strain over a large cube in a rocks glass.', 'Garnish with an orange slice or expressed peel.'], glass: 'Rocks glass', garnish: 'Orange slice', strength: 'Bittersweet' },
  { id: 'moscow-mule', name: 'Moscow Mule', spirit: 'Vodka', description: 'Refreshing vodka, lime and lively ginger beer.', ingredients: ['2 oz vodka', '½ oz fresh lime juice', '4 oz ginger beer'], method: ['Fill a copper mug or highball with ice.', 'Add vodka and lime juice.', 'Top with ginger beer and stir gently.', 'Garnish with a lime wedge and mint.'], glass: 'Copper mug', garnish: 'Lime & mint', strength: 'Refreshing' },
  { id: 'whiskey-sour', name: 'Whiskey Sour', spirit: 'Whiskey', description: 'A velvety classic with fresh lemon and a balanced finish.', ingredients: ['2 oz bourbon', '¾ oz fresh lemon juice', '¾ oz simple syrup', 'Optional: ½ oz egg white'], method: ['Add ingredients to a shaker; if using egg white, dry-shake first.', 'Add ice and shake again until cold.', 'Strain into a rocks glass over ice or into a coupe.', 'Garnish with a cherry and lemon.'], glass: 'Rocks or coupe', garnish: 'Cherry & lemon', strength: 'Citrus-balanced' },
  { id: 'french-75', name: 'French 75', spirit: 'Sparkling', description: 'A celebratory mix of gin, lemon and sparkling wine.', ingredients: ['1 oz gin', '½ oz fresh lemon juice', '½ oz simple syrup', '3 oz chilled Champagne or sparkling wine'], method: ['Shake gin, lemon and syrup with ice.', 'Strain into a chilled flute.', 'Top gently with sparkling wine.', 'Garnish with a lemon twist.'], glass: 'Flute', garnish: 'Lemon twist', strength: 'Light & sparkling' },
  { id: 'daiquiri', name: 'Daiquiri', spirit: 'Rum', description: 'The elegant original: rum, lime and just enough sweetness.', ingredients: ['2 oz white rum', '1 oz fresh lime juice', '¾ oz simple syrup'], method: ['Add all ingredients to a shaker with ice.', 'Shake until very cold.', 'Double-strain into a chilled coupe.', 'Garnish with a lime wheel if desired.'], glass: 'Coupe', garnish: 'Lime wheel', strength: 'Clean & tart' },
  { id: 'dark-stormy', name: 'Dark ’n’ Stormy', spirit: 'Rum', description: 'Dark rum layered with spicy ginger beer and lime.', ingredients: ['2 oz dark rum', '4 oz ginger beer', '½ oz fresh lime juice'], method: ['Fill a highball glass with ice.', 'Add ginger beer and lime juice.', 'Float dark rum over the top.', 'Garnish with a lime wedge.'], glass: 'Highball', garnish: 'Lime wedge', strength: 'Spiced' },
  { id: 'paloma', name: 'Paloma', spirit: 'Tequila', description: 'A lively tequila highball with grapefruit and lime.', ingredients: ['2 oz blanco tequila', '½ oz fresh lime juice', '3 oz grapefruit soda', 'Pinch of salt'], method: ['Build tequila, lime and salt in an ice-filled highball.', 'Top with grapefruit soda.', 'Stir gently to combine.', 'Garnish with a grapefruit wedge.'], glass: 'Highball', garnish: 'Grapefruit wedge', strength: 'Crisp & citrusy' },
  { id: 'tom-collins', name: 'Tom Collins', spirit: 'Gin', description: 'Gin, lemon and bubbles in a tall, refreshing classic.', ingredients: ['2 oz gin', '1 oz fresh lemon juice', '¾ oz simple syrup', 'Club soda'], method: ['Shake gin, lemon and syrup with ice.', 'Strain into an ice-filled Collins glass.', 'Top with club soda and stir gently.', 'Garnish with lemon and a cherry.'], glass: 'Collins glass', garnish: 'Lemon & cherry', strength: 'Light & refreshing' },
  { id: 'aperol-spritz', name: 'Aperol Spritz', spirit: 'Sparkling', description: 'A bright Italian aperitivo with a bittersweet sparkle.', ingredients: ['3 oz Prosecco', '2 oz Aperol', '1 oz soda water'], method: ['Fill a wine glass with ice.', 'Add Prosecco, then Aperol.', 'Top with soda water and stir gently.', 'Garnish with an orange slice.'], glass: 'Wine glass', garnish: 'Orange slice', strength: 'Easy-drinking' },
];

var FILTERS = ['All', 'Whiskey', 'Vodka', 'Tequila', 'Gin', 'Rum', 'Sparkling'];

export function CocktailDashboard(props: { isActive: boolean }) {
  var [filter, setFilter] = useState('All');
  var [selectedId, setSelectedId] = useState('old-fashioned');
  var [servings, setServings] = useState(1);
  var [favorites, setFavorites] = useState<string[]>(function () {
    try { return JSON.parse(localStorage.getItem('glance:cocktailFavorites:v1') || '[]') as string[]; }
    catch (_err) { return []; }
  });
  var [showFavorites, setShowFavorites] = useState(false);

  var visible = useMemo(function () {
    return COCKTAILS.filter(function (drink) {
      return (filter === 'All' || drink.spirit === filter) && (!showFavorites || favorites.indexOf(drink.id) >= 0);
    });
  }, [filter, showFavorites, favorites]);
  var selected = COCKTAILS.filter(function (drink) { return drink.id === selectedId; })[0] || COCKTAILS[0];

  function toggleFavorite(id: string) {
    var next = favorites.indexOf(id) >= 0
      ? favorites.filter(function (item) { return item !== id; })
      : favorites.concat([id]);
    setFavorites(next);
    try { localStorage.setItem('glance:cocktailFavorites:v1', JSON.stringify(next)); } catch (_err) {}
  }

  function scaledIngredient(value: string): string {
    if (servings === 1) return value;
    return value.replace(/^(\d+(?:\.\d+)?)/, function (amount) {
      var scaled = Number(amount) * servings;
      return String(Number(scaled.toFixed(2)));
    });
  }

  return (
    <section class="carousel-slide cocktail-slide" aria-label="Cocktail lounge" aria-hidden={!props.isActive}>
      <div class="cocktail-shell">
        <header class="cocktail-header">
          <div>
            <div class="cocktail-eyebrow">THE PRIVATE BAR · EST. AFTER HOURS</div>
            <h1>THE COCKTAIL LOUNGE</h1>
            <p>Classics, perfectly poured.</p>
          </div>
          <div class="cocktail-mark" aria-hidden="true">✦</div>
        </header>

        <div class="cocktail-layout">
          <aside class="cocktail-library">
            <div class="cocktail-library-top">
              <span>THE COLLECTION</span>
              <button type="button" class={showFavorites ? 'cocktail-fav-filter active' : 'cocktail-fav-filter'} onClick={function () { setShowFavorites(!showFavorites); }}>
                ♥ Favorites
              </button>
            </div>
            <div class="cocktail-filters">
              {FILTERS.map(function (item) {
                return <button type="button" key={item} class={filter === item ? 'active' : ''} onClick={function () { setFilter(item); setShowFavorites(false); }}>{item}</button>;
              })}
            </div>
            <div class="cocktail-list">
              {visible.map(function (drink) {
                return <button type="button" key={drink.id} class={selected.id === drink.id ? 'cocktail-list-item selected' : 'cocktail-list-item'} onClick={function () { setSelectedId(drink.id); setServings(1); }}>
                  <span class="cocktail-list-symbol">◇</span>
                  <span><strong>{drink.name}</strong><small>{drink.spirit} · {drink.glass}</small></span>
                  {favorites.indexOf(drink.id) >= 0 ? <span class="cocktail-heart">♥</span> : null}
                </button>;
              })}
              {visible.length === 0 ? <p class="cocktail-empty">No favorites in this category yet.</p> : null}
            </div>
          </aside>

          <main class="cocktail-detail">
            <div class="cocktail-hero">
              <div class="cocktail-hero-glow"></div>
              <div class="cocktail-glass-art" aria-hidden="true">
                <div class="cocktail-glass-rim"></div>
                <div class="cocktail-glass-bowl"><span></span></div>
                <div class="cocktail-glass-stem"></div>
                <div class="cocktail-glass-foot"></div>
              </div>
              <div class="cocktail-hero-copy">
                <span class="cocktail-featured">SIGNATURE SELECTION</span>
                <h2>{selected.name}</h2>
                <p>{selected.description}</p>
                <div class="cocktail-tags"><span>{selected.spirit}</span><span>{selected.strength}</span></div>
              </div>
              <button type="button" class={favorites.indexOf(selected.id) >= 0 ? 'cocktail-save saved' : 'cocktail-save'} onClick={function () { toggleFavorite(selected.id); }} aria-label="Toggle favorite">
                {favorites.indexOf(selected.id) >= 0 ? '♥' : '♡'}
              </button>
            </div>

            <div class="cocktail-recipe">
              <div class="cocktail-recipe-heading">
                <div><span class="cocktail-eyebrow">THE RECIPE</span><h3>Ingredients & preparation</h3></div>
                <div class="cocktail-servings">
                  <span>POURS</span>
                  {[1, 2, 4].map(function (count) { return <button type="button" class={servings === count ? 'active' : ''} onClick={function () { setServings(count); }}>{count}</button>; })}
                </div>
              </div>
              <div class="cocktail-recipe-columns">
                <div>
                  <h4>INGREDIENTS</h4>
                  <ul>{selected.ingredients.map(function (item) { return <li>{scaledIngredient(item)}</li>; })}</ul>
                  <div class="cocktail-meta"><span>GLASS</span>{selected.glass}</div>
                  <div class="cocktail-meta"><span>GARNISH</span>{selected.garnish}</div>
                </div>
                <div>
                  <h4>METHOD</h4>
                  <ol>{selected.method.map(function (step) { return <li>{step}</li>; })}</ol>
                </div>
              </div>
            </div>
            <footer class="cocktail-footer">A GOOD EVENING, WELL MIXED <span>✦</span></footer>
          </main>
        </div>
      </div>
    </section>
  );
}
